// The plan on the dashboard ("My path"): its stops and which are done, the
// stop that is open or selected, the note shown when a stop is marked done,
// the arrival strip, the section tabs and the progress. The dashboard runs this
// hook, so all of it stays while another view or a drawer is open. The screen
// itself is PlanView.tsx.

import { useEffect, useMemo, useState } from "react";
import { getDoneSteps, getStopFeedback, Plan, saveDoneSteps } from "../lib/api";
import { planToTasks, Section, Task, tasks } from "../lib/plan";
import { Profile } from "../lib/profile";
import { useExpandable } from "../ui/useExpandable";

export function useRoute({ plan, userId, profile }: { plan: Plan | null; userId: number | null; profile: Profile }) {
  // Use the AI-generated stops when available; otherwise fall back to the
  // built-in starter list so the dashboard always renders something.
  const stops = useMemo<Task[]>(() => (plan && plan.stops.length > 0 ? planToTasks(plan.stops) : tasks), [plan]);

  // Done steps are saved by step id (the title for the built-in starter stops),
  // so they survive a refresh and a plan rebuilt after a profile change.
  const [doneSteps, setDoneSteps] = useState<string[]>([]);
  const doneKey = (task: Task) => task.stepId || task.title;
  const completed = useMemo(
    () => stops.filter((task) => doneSteps.includes(doneKey(task))).map((task) => task.id),
    [stops, doneSteps],
  );
  useEffect(() => {
    if (userId == null) return;
    getDoneSteps(userId)
      .then(setDoneSteps)
      .catch(() => {
        // backend unreachable: start with nothing done
      });
  }, [userId]);
  const [selectedTask, setSelectedTask] = useState<Task>(stops[0]);
  // Stops open on hover (mouse) or tap, like the documents.
  const { expanded: expandedTask, rowProps: stopRowProps } = useExpandable<number>();

  // Short AI feedback shown inside a stop once it's marked complete.
  const [feedback, setFeedback] = useState<
    Record<
      number,
      {
        loading: boolean;
        text?: string;
      }
    >
  >({});

  // Steps whose details the local AI is still writing (the plan is shown meanwhile).
  const writingCount = stops.filter((task) => task.pending).length;

  // Derive the arrival strip from the known profile info.
  const arrivalDate = profile.arrival ? new Date(profile.arrival) : null;
  const hasArrival = arrivalDate !== null && !Number.isNaN(arrivalDate.getTime());
  const arrivalLabel = hasArrival
    ? arrivalDate!.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase()
    : "—";
  const daysToGo = hasArrival ? Math.ceil((arrivalDate!.getTime() - Date.now()) / 86_400_000) : null;
  const arrivalCountdown =
    daysToGo === null
      ? ""
      : daysToGo > 1
        ? `${daysToGo} days to go`
        : daysToGo === 1
          ? "Tomorrow"
          : daysToGo === 0
            ? "Today"
            : "Arrived";
  const arrivalText = hasArrival
    ? arrivalDate!.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  // The first stop in plan order that isn't done yet: what to do next.
  const nextStop = stops.find((task) => !completed.includes(task.id));

  // "In Switzerland" or "At BFH", or every stop. Stop numbers stay those of the whole plan.
  // Settling in Switzerland comes first, then BFH, then everything together.
  const [sectionFilter, setSectionFilter] = useState<"all" | Section>("switzerland");
  const hasBfhSection = stops.some((task) => task.section === "bfh");
  const sectionOf = (task: Task): Section => task.section ?? "switzerland";
  // Progress counts the stops of the tab the student is looking at.
  const sectionStops = () => (sectionFilter === "all" || !hasBfhSection ? stops : visibleStops);
  const visibleStops = useMemo(
    () => (sectionFilter === "all" ? stops : stops.filter((task) => (task.section ?? "switzerland") === sectionFilter)),
    [stops, sectionFilter],
  );
  const progressStops = sectionStops();
  const progressDone = progressStops.filter((task) => completed.includes(task.id)).length;
  const progress = progressStops.length ? Math.round((progressDone / progressStops.length) * 100) : 0;

  const groupedTasks = useMemo(
    () =>
      visibleStops.reduce<Record<string, Task[]>>((groups, task) => {
        groups[task.phase] = [...(groups[task.phase] || []), task];
        return groups;
      }, {}),
    [visibleStops],
  );

  // Mark a stop complete/incomplete. On completion, ask the local AI for a
  // short note about what it unlocks and what to focus on next.
  async function toggleTask(stop: Task) {
    const id = stop.id;
    const willComplete = !completed.includes(id);
    const key = doneKey(stop);
    const next = willComplete ? [...doneSteps, key] : doneSteps.filter((done) => done !== key);
    setDoneSteps(next);
    if (userId != null) {
      saveDoneSteps(userId, next).catch(() => {
        // not saved: it stays done for this visit
      });
    }

    if (!willComplete) {
      setFeedback((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      return;
    }

    setFeedback((current) => ({ ...current, [id]: { loading: true } }));
    try {
      const remaining = stops.filter((t) => t.id !== id && !completed.includes(t.id)).map((t) => t.title);
      const text = await getStopFeedback(profile, stop.title, remaining);
      setFeedback((current) => ({ ...current, [id]: { loading: false, text } }));
    } catch {
      setFeedback((current) => ({
        ...current,
        [id]: { loading: false, text: "" },
      }));
    }
  }

  return {
    stops,
    completed,
    selectedTask,
    setSelectedTask,
    expandedTask,
    stopRowProps,
    feedback,
    toggleTask,
    writingCount,
    arrivalLabel,
    arrivalCountdown,
    arrivalText,
    nextStop,
    sectionFilter,
    setSectionFilter,
    hasBfhSection,
    sectionOf,
    progress,
    progressDone,
    progressStops,
    groupedTasks,
  };
}
