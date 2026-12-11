# Builds the HelvetiStart interview workbooks in the style of Flatty_Interviews.xlsx:
# Arial, navy header row, light-blue section rows, yellow answer cells with
# dropdowns, grey "Feeds" column.
#
#   python build_interviews.py docs/interviews
#
# writes three workbooks, each with its empty template(s) and the filled-in
# sessions (filled.py):
#   students/HelvetiStart_Student_Interviews.xlsx   Guide, one template per group, E01 ...
#   user-tests/HelvetiStart_User_Tests.xlsx         Guide, template, test materials, T05 ..., Findings
#   experts/HelvetiStart_Expert_Interviews.xlsx     template, X01 ...
# Participants are named by code only (E01, T05, X01), never by name.
import math
import os
import sys

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

OUT_DIR = sys.argv[1]

NAVY = "FF1F3864"
SECTION = "FFD9E1F2"
ANSWER = "FFFFF2CC"
RESULT = "FFEDEDED"
GREY = "FF595959"
ORANGE = "FFC55A11"
EDGE = Side(style="thin", color="FFBFBFBF")
BOX = Border(left=EDGE, right=EDGE, top=EDGE, bottom=EDGE)


def font(**kw):
    return Font(name="Arial", size=kw.pop("size", 10), **kw)


TOP = Alignment(vertical="top", wrap_text=True)

GROUPS = {
    "W": "EU West",
    "E": "EU East",
    "N": "Non-EU",
}
EU = {"W", "E"}
ALL = {"W", "E", "N"}

YESNO = '"Yes,No"'
RANK8 = '"1,2,3,4,5,6,7,8,Not a problem"'

# ---------------------------------------------------------------------------
# Interview content. Each row: (kind, text, feeds, groups, validation)
#   kind: "section" | "q" (numbered question) | "item" (unnumbered line) | "note"
#   groups: which templates include the row (ALL, EU, {"N"} ...)
# A dict for text means the wording differs per group.
# ---------------------------------------------------------------------------
CARD_PERMIT = {
    "W": "Residence permit: rules, documents and registration",
    "E": "Residence permit: rules, documents and registration",
    "N": "Visa and residence permit: rules, documents and order",
}

INTERVIEW = [
    ("section", "Before: consent given, citizenship matches this template's group, HelvetiStart NOT shown", None, ALL, None),
    ("item", "Consent for anonymous use given?", "Ethics", ALL, YESNO),
    ("item", "Consent to audio recording given? (only for word-for-word quotes; deleted after transcription)", "Quotes, analysis", ALL, YESNO),
    ("item", "Citizenship (as on the passport) matches this template's group? (see Guide)", "Sample, group comparison", ALL, YESNO),

    ("section", "1. Warm-up and profile (3 min)", None, ALL, None),
    ("q", "Where are you from, and which passport(s) do you hold?", "Sample, group", ALL, None),
    ("q", "What do you study at BFH, and how are you here: exchange semester, double degree or full degree? For how long?", "Sample, plan rules", ALL, None),
    ("q", "When did you arrive in Switzerland (or when will you)? Where do you live: City of Bern or another municipality?", "Sample, plan rules", ALL, None),
    ("q", "Which languages do you speak, and how well do you understand German? Is this your first time living abroad?", "Sample, persona, letters", ALL, None),

    ("section", "2. The whole story (5 min)", None, ALL, None),
    ("q", "Tell me everything you had to organise, from your acceptance letter until now, in the order you did it. (let them talk; note the order and what came first)", "Journey map, plan order", ALL, None),
    ("q", "What was the hardest part? Why? (no suggestions)", "Pain points, quotes", ALL, None),
    ("q", "Was there a moment you felt lost, stressed or close to giving up? What happened?", "Quotes, persona", ALL, None),
    ("q", "Did you do anything in the wrong order or too late? What did it cost you (money, time, stress)?", "Plan order, deadlines", ALL, None),

    ("section", "3. Information and trust (2 min)", None, ALL, None),
    ("q", "Where did you look for information (BFH handbook or e-mails, SEM or city websites, Facebook or WhatsApp groups, friends, buddies, ChatGPT ...)? Which one actually helped? Did any of it contradict other sources or turn out to be wrong?", "Sources, knowledge base, trust", ALL, None),
    ("q", "Official pages are often only in German. How did you handle that (translator, ChatGPT, asked someone)?", "Language, documents feature", ALL, None),

    # --- 4. The part that differs most between groups -----------------------
    ("section", {"W": "4. Registration and residence permit (7 min)", "E": "4. Registration and residence permit (7 min)", "N": "4. Visa and residence permit (7 min)"}, None, ALL, None),
    # Non-EU: visa, then the permit card after arrival
    ("q", "Did you need a visa? When did you start the application, and how long did it take until you had it?", "Visa lead time (non-EU)", {"N"}, None),
    ("q", "Which documents were hardest to get (admission letter, proof of financial means, rental agreement, insurance)? Did one requirement depend on another (e.g. the visa needs a rental contract, the landlord wants a permit)?", "Pain points, plan order (non-EU)", {"N"}, None),
    ("q", "How was dealing with the Swiss embassy or consulate (appointments, language, fees, answers to your questions)?", "Pain points (non-EU)", {"N"}, None),
    ("q", "Was anything delayed, rejected or sent back? What happened, and what did it change (later arrival, missed Welcome Days)?", "Late-step warnings (non-EU)", {"N"}, None),
    ("q", "After arriving: how did registering with the municipality and the biometrics appointment go? How long until you had your permit card?", "Registration step (non-EU)", {"N"}, None),
    ("q", "While waiting for the visa or the permit card, what couldn't you do (open a bank account, sign a phone or flat contract, travel)?", "Step dependencies (non-EU)", {"N"}, None),
    # EU (West and East): registration and the permit
    ("q", "Before you arrived, did you know you had to register with the municipality and get a residence permit? Where did you learn it?", "Awareness, persona (EU)", EU, None),
    ("q", "How did registration go (online form or office, documents, appointment, fee)? How long until you had your permit card?", "Registration step (EU)", EU, None),
    ("q", "Which permit did you get (L or B)? Did you understand why that one?", "Permit rules (EU)", EU, None),
    ("q", "What was unclear or went wrong (the deadline after arrival, documents, proof of financial means)?", "Pain points (EU)", EU, None),
    ("q", "While waiting for the permit card, what couldn't you do (open a bank account, sign a phone or flat contract)?", "Step dependencies (EU)", EU, None),
    # EU East only
    ("q", "Did any office, landlord, bank, website or AI tool treat you as a non-EU citizen, or apply other rules to you because of your country? What happened?", "Citizenship check, trust (EU East)", {"E"}, None),
    ("q", "Proving that you have enough money for your stay: how hard was that for you, given the cost of living here compared with home?", "Budget step, persona (EU East)", {"E"}, None),
    # EU West only
    ("q", "Was there anything you thought you could skip as an EU citizen, and later found out you couldn't?", "Misconceptions (EU West)", {"W"}, None),

    ("section", "5. Health insurance (2 min)", None, ALL, None),
    ("q", "Which health cover did you arrive with? Did you have to take out Swiss insurance, or apply for an exemption?", "Insurance step", ALL, None),
    ("q", {"W": "Did you use your EHIC to apply for an exemption? How did it go (online tool, letters, how long until you had an answer)?",
           "E": "Did you use your EHIC to apply for an exemption? How did it go (online tool, letters, how long until you had an answer)?",
           "N": "Was your insurance from home accepted, or did you need Swiss insurance? Who told you, and when?"},
     {"W": "Insurance (EU)", "E": "Insurance (EU)", "N": "Insurance (non-EU)"}, ALL, None),

    ("section", "6. Housing (1 min). Only the parts that affect other steps", None, ALL, None),
    ("q", "How did you find your accommodation, and did it hold up anything else (visa, registration)? Did a landlord ask for something you couldn't provide yet (permit, Swiss bank account, guarantor, debt register extract)?", "Housing step, step dependencies", ALL, None),

    ("section", "7. Money, phone and work (3 min)", None, ALL, None),
    ("q", "How did you open a Swiss bank account and get a Swiss phone number? What did they ask for?", "Bank and phone steps", ALL, None),
    ("q", "Were the costs (rent, insurance, fees) what you expected? What surprised you?", "Budget step", ALL, None),
    ("q", {"W": "Do you work or plan to work here? Do you know which rules apply to you (e.g. hours, insurance)? Where did you find them?",
           "E": "Do you work or plan to work here? Do you know which rules apply to you (e.g. hours, insurance)? Where did you find them?",
           "N": "Do you work or plan to work here? Do you know which rules apply to you (hours, permission)? Did you or your employer have to apply for permission?"},
     {"W": "Work rules (EU)", "E": "Work rules (EU)", "N": "Work rules (non-EU)"}, ALL, None),

    ("section", "8. BFH and studies (2 min)", None, ALL, None),
    ("q", "How did IS-Academia registration, choosing your modules and the Learning Agreement go? Did you miss anything or do it late?", "BFH steps", ALL, None),
    ("q", "How did you hear about BFH's deadlines (e-mails, handbook, Welcome Days)? What helped most: Welcome Days, buddies, the International Office?", "BFH calendar, coordinator tips", ALL, None),

    ("section", "9. Letters, documents and deadlines (3 min)", None, ALL, None),
    ("q", "Which official letters or documents in German (or French) did you get, including bills you didn't expect (e.g. the radio and TV fee, a tax letter)? What did you do with them?", "Documents feature, plan steps", ALL, None),
    ("q", "Did you ever miss a deadline, or almost miss one? What was it, and why?", "Deadlines, late warnings", ALL, None),
    ("q", "How do you keep track of what to do and by when (notes, calendar, e-mails)?", "Plan, progress", ALL, None),

    ("section", "10. AI and the ideal helper (3 min)", None, ALL, None),
    ("q", "Did you use ChatGPT or another AI for any of this? What for? Was anything it told you wrong?", "Trust (AI), baseline", ALL, None),
    ("q", "If you could have had any helper (person or tool) from the start, what would it have done for you?", "Ideal solution", ALL, None),
    ("q", "Would you upload your official letters to a helper app? What would make you comfortable with that (e.g. it runs on your own computer and sends nothing away)? What would an answer need to show so that you believe it (source link, date checked, who says so)?", "Privacy, trust, sources", ALL, None),

    ("section", "11. Check our assumptions (3 min). Only now show the eight cards. Rank 1 = biggest problem.", None, ALL, None),
    ("item", "Knowing what to do in which order (permit or visa, housing, registration, insurance)", "Pain point ranking", ALL, RANK8),
    ("item", "Knowing the deadlines and not missing them", "Pain point ranking", ALL, RANK8),
    ("item", "Understanding official letters and websites in German", "Pain point ranking", ALL, RANK8),
    ("item", CARD_PERMIT, "Pain point ranking", ALL, RANK8),
    ("item", "Health insurance: what you need, and the exemption", "Pain point ranking", ALL, RANK8),
    ("item", "Information spread over many websites, some of it contradicting", "Pain point ranking", ALL, RANK8),
    ("item", "BFH admin (IS-Academia, modules, Learning Agreement)", "Pain point ranking", ALL, RANK8),
    ("item", "Money: bank account, costs, proof of financial means", "Pain point ranking", ALL, RANK8),
    ("q", "Is anything important missing from these cards?", "Pain point ranking", ALL, None),

    ("section", "12. Close (1 min)", None, ALL, None),
    ("q", "Anything else we should know?", None, ALL, None),
    ("q", "Documents to send within 48 hours (list which): an official letter you got, a confusing e-mail or form. Ask them to remove names, addresses and numbers first.", "Test documents (documents feature)", ALL, None),
    ("item", "Documents received (date and which)", "Test documents (documents feature)", ALL, None),
    ("q", "Willing to try the prototype in a separate session later?", "User test recruiting", ALL, YESNO),

    ("section", "After the session", None, ALL, None),
    ("item", "Best quote (word for word)", "Quotes", ALL, None),
    ("item", "Surprises / things we did not expect", "Discussion", ALL, None),
    ("item", "Anything that seemed specific to this group (compare with the other two)", "Group comparison", ALL, None),
]

# Section minutes, for the timing check on the Guide sheet.
TIMING = [
    ("1. Warm-up and profile", 3),
    ("2. The whole story", 5),
    ("3. Information and trust", 2),
    ("4. Visa or residence permit (differs per group)", 7),
    ("5. Health insurance", 2),
    ("6. Housing", 1),
    ("7. Money, phone and work", 3),
    ("8. BFH and studies", 2),
    ("9. Letters, documents and deadlines", 3),
    ("10. AI and the ideal helper", 3),
    ("11. Check our assumptions (cards)", 3),
    ("12. Close", 1),
]

# ---------------------------------------------------------------------------
# User test
# ---------------------------------------------------------------------------
TASKS = [
    ("Task 1. Sign up and create your plan, using your own situation (or the scenario card for your group).", None),
    ("Task 2. Find out what you have to do next, and by when.", "Did they name the right step and deadline?"),
    ("Task 3. Find out how to register with the municipality: what to bring, and open the official form.", None),
    ("Task 4. Ask HelvetiStart a question about your situation (e.g. 'Can I work while studying?'). Show me where the answer comes from.", None),
    ("Task 5. Upload the sample letter (Test materials). What does it ask you to do, and by when? Keep it in your Documents.", "Did they get the deadline right?"),
    ("Task 6. You now plan to work part-time. Change your profile, update your plan, and tell me what changed.", None),
]

CARDS_FIT = [
    "Knowing what to do in which order",
    "Knowing the deadlines and not missing them",
    "Understanding official letters and websites in German",
    "Visa or residence permit: rules, documents and order",
    "Health insurance: what you need, and the exemption",
    "Information spread over many websites",
    "BFH admin (IS-Academia, modules, Learning Agreement)",
    "Money: bank account, costs, proof of financial means",
]


def text_for(value, group):
    return value[group] if isinstance(value, dict) else value


def row_height(text, width_chars=68, answer=None):
    def lines(value, width):
        return sum(max(1, math.ceil(len(part) / width)) for part in str(value).split("\n")) if value not in (None, "") else 1
    n = max(lines(text, width_chars), lines(answer, 64))
    return max(30, 13 * n + 6)


def setup_sheet(ws, title, subtitle, header_line="Code / date / interviewer:"):
    ws.column_dimensions["A"].width = 5
    ws.column_dimensions["B"].width = 62
    ws.column_dimensions["C"].width = 60
    ws.column_dimensions["D"].width = 22
    ws["A1"] = title
    ws["A1"].font = font(size=14, bold=True)
    ws.row_dimensions[1].height = 18
    ws["A2"] = subtitle
    ws["A2"].font = font(color=GREY)
    ws["A3"] = header_line
    ws["A3"].font = font(bold=True)
    for col, label in zip("ABCD", ["#", "Question / item", "Answer", "Feeds"]):
        cell = ws[f"{col}5"]
        cell.value = label
        cell.font = font(bold=True, color="FFFFFFFF")
        cell.fill = PatternFill("solid", fgColor=NAVY)
        cell.alignment = TOP
        cell.border = BOX
    ws.freeze_panes = "A6"
    ws.page_setup.orientation = "landscape"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


class Writer:
    """Writes rows in the template's style and collects dropdown validations."""

    def __init__(self, ws, answers=None):
        self.ws = ws
        self.row = 6
        self.validations = {}
        self.answers = answers or {}  # filled-in sheets: key -> answer

    def section(self, text):
        cell = self.ws.cell(self.row, 1, text)
        cell.font = font(bold=True)
        for col in range(1, 5):
            self.ws.cell(self.row, col).fill = PatternFill("solid", fgColor=SECTION)
        self.row += 1

    def line(self, number, text, feeds=None, validation=None, answer=True, own=False, bold=False, grey=False, key=None):
        ws, r = self.ws, self.row
        value = self.answers.get(key) if key is not None else None
        if number is not None:
            c = ws.cell(r, 1, number)
            c.font = font(bold=own, color=ORANGE if own else None)
            c.alignment = TOP
        b = ws.cell(r, 2, text)
        b.font = font(bold=bold, color=GREY if grey else None)
        b.alignment = TOP
        if answer:
            c = ws.cell(r, 3, value)
            c.font = font()
            c.fill = PatternFill("solid", fgColor=ANSWER)
            c.border = BOX
            c.alignment = TOP
        if feeds:
            d = ws.cell(r, 4, feeds)
            d.font = font(color=GREY)
            d.alignment = TOP
        if validation:
            self.validations.setdefault(validation, []).append(f"C{r}")
        ws.row_dimensions[r].height = row_height(text, answer=value)
        self.row += 1
        return r

    def formula(self, label, formula, number_format="0.0"):
        ws, r = self.ws, self.row
        ws.cell(r, 2, label).font = font(bold=True)
        ws.cell(r, 2).alignment = TOP
        c = ws.cell(r, 3, formula)
        c.font = font(bold=True)
        c.fill = PatternFill("solid", fgColor=RESULT)
        c.border = BOX
        c.number_format = number_format
        self.row += 1
        return r

    def finish(self):
        for spec, cells in self.validations.items():
            if spec.startswith('"'):
                dv = DataValidation(type="list", formula1=spec, allow_blank=True)
            else:  # "1-5" style whole-number scale
                low, high = spec.split("-")
                dv = DataValidation(type="whole", operator="between", formula1=low, formula2=high, allow_blank=True)
                dv.error = f"Enter a whole number from {low} to {high}."
            for cell in cells:
                dv.add(cell)
            self.ws.add_data_validation(dv)


def interview_sheet(wb, group, session=None):
    """The group's template, or (with a session from filled.py) a filled-in copy named after its code."""
    name = GROUPS[group]
    if session:
        ws = wb.create_sheet(session["code"])
        setup_sheet(ws, f"Student interview ({name}): {session['code']}", session["note"], session["header"])
    else:
        ws = wb.create_sheet(f"{name} TEMPLATE")
        setup_sheet(
            ws,
            f"Student interview ({name}): {group}__",
            f"Duplicate this sheet and rename it to the code ({group}01, {group}02, ...). Do not show or describe HelvetiStart. "
            "An orange number means the question is asked only in this group's template, or worded for this group.",
        )
    w = Writer(ws, session["answers"] if session else None)
    number = 0
    for kind, text, feeds, groups, validation in INTERVIEW:
        if group not in groups:
            continue
        # Orange number: asked only in some groups, or worded differently per group.
        own = groups != ALL or isinstance(text, dict)
        text = text_for(text, group)
        feeds = text_for(feeds, group) if feeds else None
        if kind == "section":
            w.section(text)
        elif kind == "q":
            number += 1
            w.line(number, text, feeds, validation, own=own, key=number)
        else:
            w.line(None, text, feeds, validation, key=text)
    w.finish()
    return ws


def user_test_sheet(wb, session=None):
    """The user-test template, or (with a session from filled.py) a filled-in copy named after its code."""
    if session:
        ws = wb.create_sheet(session["code"])
        setup_sheet(ws, f"HelvetiStart user test: {session['code']}", session["note"], session["header"])
    else:
        ws = wb.create_sheet("User test TEMPLATE")
        setup_sheet(
            ws,
            "HelvetiStart user test: T__",
            "Duplicate this sheet and rename it to the code (T01, T02, ...). Separate session, after the interviews. "
            "Use the participant's own situation, or the scenario card for their group (Test materials).",
        )
    w = Writer(ws, session["answers"] if session else None)

    def in_app():
        # The app's questionnaire (src/Feedback.tsx) asks this section: a note for the interviewer, on the template only.
        if not session:
            w.line(None, "(The tester completes this section in the app, under 'Feedback'. Don't ask it out loud.)", answer=False, grey=True)

    w.section("Before: consent, HelvetiStart running (backend and Ollama on), fresh test account, sample letter saved on the desktop")
    w.line(None, "Interview code of this student, if they were interviewed (e.g. N03)", "Links to the interviews", key="interview")
    w.line(None, "Group", "Group comparison", '"EU West,EU East,Non-EU"', key="group")
    w.line(None, "Consent for anonymous use given?", "Ethics", YESNO, key="consent")
    w.line(None, "Say: 'We test the app, not you. Please think aloud. I will only help if you are stuck for a minute.'", answer=False, grey=True)

    w.section("1. Tasks (15 min). Note whether they managed and where they got stuck. Time is not measured.")
    for i, (task, check) in enumerate(TASKS, 1):
        w.line(None, task, "Task success", '"Done alone,Done with help,Not done"', key=f"task{i}")
        if check:
            w.line(None, check, "Correctness", YESNO, key=f"check{i}")
        w.line(None, "Where did they get stuck? What did they say?", "Usability problems", key=f"stuck{i}")

    w.section("2. Trust (2 min). Student fills in: 1 = strongly disagree, 5 = strongly agree.")
    if session:  # how T05 was run, before the questionnaire moved into the app
        w.line(None, "Ask A during task 4, before they open the sources; ask B right after they opened them. Ask C to E after the tasks.", answer=False, grey=True)
    else:
        w.line(None, "(The tester completes A to E in the app, under 'Feedback'. Don't ask them out loud; only ask the last question.)", answer=False, grey=True)
    trust = [
        ("A", "Before opening the sources: 'I trust the assistant's answer.'", "Trust, sources"),
        ("B", "After opening the sources: 'I trust the assistant's answer.'", "Trust, sources"),
        ("C", "'I trust the deadlines shown in my plan.'", "Trust, plan"),
        ("D", "'I trust the explanation of my document.'", "Trust, documents"),
        ("E", "'I would be comfortable uploading my real official letters to HelvetiStart.'", "Privacy"),
    ]
    for code, text, feeds in trust:
        w.line(code, text, feeds, "1-5", key=code)
    w.line(None, "What made you trust it more or less?", "Trust, discussion", key="trust_why")

    w.section("3. System Usability Scale (SUS). Student fills in: 1 = strongly disagree, 5 = strongly agree.")
    in_app()
    sus = [
        "I think that I would like to use this system frequently.",
        "I found the system unnecessarily complex.",
        "I thought the system was easy to use.",
        "I think that I would need the support of a technical person to be able to use this system.",
        "I found the various functions in this system were well integrated.",
        "I thought there was too much inconsistency in this system.",
        "I would imagine that most people would learn to use this system very quickly.",
        "I found the system very cumbersome to use.",
        "I felt very confident using the system.",
        "I needed to learn a lot of things before I could get going with this system.",
    ]
    first = w.row
    for i, text in enumerate(sus, 1):
        w.line(i, text, "SUS", "1-5", key=f"sus{i}")
    r = list(range(first, first + 10))
    odd = "+".join(f"(C{r[i]}-1)" for i in range(0, 10, 2))
    even = "+".join(f"(5-C{r[i]})" for i in range(1, 10, 2))
    w.formula(
        "SUS score (0 to 100, 68 = average)",
        f'=IF(COUNT(C{r[0]}:C{r[-1]})<10,"",({odd}+{even})*2.5)',
    )

    w.section("4. Technology acceptance (TAM). Student fills in: 1 = strongly disagree, 5 = strongly agree.")
    in_app()
    tam = [
        ("PU1", "Using HelvetiStart would help me know what to do and by when.", "Perceived usefulness"),
        ("PU2", "Using HelvetiStart would make settling in Switzerland less stressful.", "Perceived usefulness"),
        ("PU3", "HelvetiStart would be useful when moving to Bern.", "Perceived usefulness"),
        ("EU1", "Learning to use HelvetiStart was easy for me.", "Perceived ease of use"),
        ("EU2", "It was easy to get HelvetiStart to do what I wanted.", "Perceived ease of use"),
        ("EU3", "HelvetiStart is clear and understandable.", "Perceived ease of use"),
        ("IU1", "If I were moving to Switzerland, I would use HelvetiStart.", "Intention to use"),
        ("IU2", "I would recommend HelvetiStart to other incoming students.", "Intention to use"),
    ]
    rows = {}
    for code, text, feeds in tam:
        rows[code] = w.line(code, text, feeds, "1-5", key=code)
    w.formula("Perceived usefulness (mean)", f'=IF(COUNT(C{rows["PU1"]}:C{rows["PU3"]})<3,"",AVERAGE(C{rows["PU1"]}:C{rows["PU3"]}))', "0.00")
    w.formula("Perceived ease of use (mean)", f'=IF(COUNT(C{rows["EU1"]}:C{rows["EU3"]})<3,"",AVERAGE(C{rows["EU1"]}:C{rows["EU3"]}))', "0.00")
    w.formula("Intention to use (mean)", f'=IF(COUNT(C{rows["IU1"]}:C{rows["IU2"]})<2,"",AVERAGE(C{rows["IU1"]}:C{rows["IU2"]}))', "0.00")

    w.section("5. Problem and solution fit. 'Does HelvetiStart help with this?'")
    in_app()
    for i, card in enumerate(CARDS_FIT, 1):
        w.line(None, card, "Pain point ranking", '"Yes,Partly,No,Not a problem for me"', key=f"fit{i}")

    w.section("6. Open questions (3 min)")
    in_app()
    for i, text in enumerate(["What was confusing?", "What would you change first?", "What is missing?", "Anything else?"], 1):
        w.line(i, text, "Usability, iteration" if i < 4 else None, key=f"open{i}")

    w.section("After the session")
    w.line(None, "Best quote (word for word)", "Quotes", key="quote")
    w.line(None, "Problems found and the change we will make", "Development", key="problems")
    w.finish()
    return ws


def guide_sheet(wb, interview_sheets, filled=()):
    ws = wb.active
    ws.title = "Guide"
    ws.column_dimensions["A"].width = 30
    ws.column_dimensions["B"].width = 16
    ws.column_dimensions["C"].width = 52
    ws.column_dimensions["D"].width = 40
    ws.column_dimensions["E"].width = 44
    r = 1

    def put(row, col, value, **kw):
        cell = ws.cell(row, col, value)
        cell.font = font(**{k: v for k, v in kw.items() if k in ("bold", "color", "size", "italic")})
        cell.alignment = TOP
        if kw.get("fill"):
            cell.fill = PatternFill("solid", fgColor=kw["fill"])
        if kw.get("box"):
            cell.border = BOX
        return cell

    def header(row, labels):
        for i, label in enumerate(labels, 1):
            put(row, i, label, bold=True, color="FFFFFFFF", fill=NAVY, box=True)

    def section(row, text):
        put(row, 1, text, bold=True)
        for col in range(1, 6):
            ws.cell(row, col).fill = PatternFill("solid", fgColor=SECTION)
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=5)

    def note(row, text):
        put(row, 1, text, color=GREY)
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=5)

    put(r, 1, "HelvetiStart interviews: how to use this workbook", size=14, bold=True)
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=5)
    ws.row_dimensions[r].height = 20
    r += 1
    put(r, 1, "Goal: find the pain points of incoming BFH students, and everything that shapes them, and compare three groups. "
              "The interview is the same for everyone except the parts tied to citizenship (visa or residence permit, insurance, work).", color=GREY)
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=5)
    ws.row_dimensions[r].height = 28
    r += 2

    section(r, "Groups (the code prefix goes into the sheet name and every note)"); r += 1
    header(r, ["Group", "Code", "Who", "Examples", "What is asked differently"]); r += 1
    groups = [
        ("EU West", "W01, W02 ...", "Citizens of EU countries that joined before 2004, and of the EFTA countries Norway, Iceland and Liechtenstein (same rules in Switzerland)",
         "Germany, France, Italy, Spain, Netherlands, Austria, Portugal", "Registration and residence permit; what they thought they could skip as EU citizens"),
        ("EU East", "E01, E02 ...", "Citizens of EU countries that joined in 2004 or later",
         "Poland, Croatia, Romania, Czechia, Hungary, Bulgaria, Slovakia", "Registration and residence permit; being treated as non-EU by mistake; proving enough money"),
        ("Non-EU", "N01, N02 ...", "Everyone else, including the United Kingdom since Brexit",
         "USA, India, China, Turkey, UK, Brazil", "Visa before travelling; the permit card after arrival; insurance from home; permission to work"),
    ]
    for g in groups:
        for i, v in enumerate(g, 1):
            put(r, i, v, box=True)
        ws.row_dimensions[r].height = 42
        r += 1
    note(r, "Suggestion: 4 to 5 interviews per group, so that the groups can be compared."); r += 2

    section(r, "Timing (the same in all three templates)"); r += 1
    header(r, ["Section", "Minutes", "", "", ""]); r += 1
    first = r
    for label, minutes in TIMING:
        put(r, 1, label, box=True)
        c = put(r, 2, minutes, box=True)
        c.font = font(color="FF0000FF")
        r += 1
    put(r, 1, "Total (target about 35)", bold=True, box=True)
    c = put(r, 2, f"=SUM(B{first}:B{r - 1})", bold=True, box=True, fill=RESULT)
    c.number_format = "0"
    r += 1
    note(r, "Blue numbers are the planned minutes; change them and the total updates."); r += 2

    section(r, "Questions per template (counted from the sheets)"); r += 1
    header(r, ["Template", "Questions", "", "", ""]); r += 1
    for sheet in interview_sheets:
        put(r, 1, sheet.title, box=True)
        c = put(r, 2, f"=COUNT('{sheet.title}'!A6:A200)", box=True, fill=RESULT)
        c.number_format = "0"
        r += 1
    note(r, "Numbered questions only; consent lines, cards and notes are not counted."); r += 2

    section(r, "How to fill in"); r += 1
    howto = [
        "Duplicate the template for each participant and rename the sheet to the code (e.g. N03).",
        "Write only in the yellow Answer cells. Where a cell has a dropdown, pick from it.",
        "The Feeds column says which analysis the answer is for (see the key below). Do not change it.",
        "An orange number marks a question asked only in that group's template, or worded differently for that group.",
        "Do not show or describe HelvetiStart during the interview. Show the eight cards only in section 11.",
        "User tests and the expert interviews have their own workbooks (../user-tests, ../experts).",
    ]
    for line in howto:
        put(r, 1, f"• {line}")
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=5)
        r += 1
    r += 1
    put(r, 1, "Example of a filled-in answer", bold=True); r += 1
    header(r, ["#", "Question / item", "Answer", "Feeds", ""]); r += 1
    example = [
        6, "What was the hardest part? Why? (no suggestions)",
        "Getting the biometrics appointment: no slot for three weeks, so no permit card and no bank account. "
        "'I felt stuck in a loop: every office wanted a paper from another office.'",
        "Pain points, quotes",
    ]
    for i, v in enumerate(example, 1):
        cell = put(r, i, v, box=True)
        if i == 3:
            cell.fill = PatternFill("solid", fgColor=ANSWER)
    ws.row_dimensions[r].height = 54
    r += 2

    section(r, "Feeds key"); r += 1
    header(r, ["Label", "", "Used for", "", ""]); r += 1
    feeds = [
        ("Journey map", "The order students did things in, and where it broke: one map per group."),
        ("Pain points / Pain point ranking", "The problem list; card ranks are compared between groups."),
        ("Plan rules, plan order, step dependencies", "Which steps the plan contains, their order, and which step needs another (plan-rules.ts)."),
        ("Late-step warnings, deadlines", "Which deadlines students miss, and how early to warn."),
        ("Sources, knowledge base", "Which sources students trust; gaps in the official sources the app uses."),
        ("Documents feature, test documents", "Which letters students get; real (anonymised) letters to test the document reader."),
        ("Trust, privacy", "What makes students trust an answer, and whether they would upload letters."),
        ("Group comparison, persona", "Differences between EU West, EU East and Non-EU; one persona per group."),
        ("Sample, ethics, quotes", "Describing the participants, consent, and word-for-word quotes."),
        ("SUS, TAM, task success, usability problems", "User test results."),
    ]
    for label, use in feeds:
        put(r, 1, label, box=True)
        put(r, 3, use, box=True)
        ws.merge_cells(start_row=r, start_column=3, end_row=r, end_column=5)
        ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=2)
        r += 1
    r += 1

    if filled:
        section(r, "Filled-in interviews"); r += 1
        header(r, ["Sheet", "Group", "Date", "Note", ""]); r += 1
        for sheet, group, date, note_text in filled:
            for i, v in enumerate((sheet, group, date, note_text), 1):
                put(r, i, v, box=True)
            r += 1
        r += 1

    ws.freeze_panes = "A2"
    ws.page_setup.orientation = "landscape"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def materials_sheet(wb):
    ws = wb.create_sheet("Test materials")
    ws.column_dimensions["A"].width = 18
    ws.column_dimensions["B"].width = 110
    ws["A1"] = "User test materials"
    ws["A1"].font = font(size=14, bold=True)
    ws["A2"] = "Scenario cards for participants who prefer not to use their own situation, and the sample letter for task 5 (save it as a .txt file on the test computer)."
    ws["A2"].font = font(color=GREY)
    r = 4
    ws.cell(r, 1, "Scenario cards").font = font(bold=True)
    for col in (1, 2):
        ws.cell(r, col).fill = PatternFill("solid", fgColor=SECTION)
    r += 1
    cards = [
        ("EU West", "Lena, 22, German citizen. Exchange semester at BFH Business School, arrives 15 February 2027, will live in the City of Bern, still looking for a room. Has a European Health Insurance Card (EHIC). Does not plan to work."),
        ("EU East", "Marko, 23, Croatian citizen. Double degree, two semesters, arrives 1 February 2027, will live in another municipality in the canton of Bern, room already arranged. Has an EHIC. Might work part-time."),
        ("Non-EU", "Priya, 24, Indian citizen. Exchange semester at BFH Business School, arrives 15 February 2027, will live in the City of Bern, still looking for a room. Has private insurance from home. Does not plan to work."),
    ]
    for label, text in cards:
        a = ws.cell(r, 1, label)
        a.font = font(bold=True)
        a.alignment = TOP
        b = ws.cell(r, 2, text)
        b.font = font()
        b.alignment = TOP
        ws.row_dimensions[r].height = 30
        r += 1
    r += 1
    ws.cell(r, 1, "Sample letter (task 5)").font = font(bold=True)
    for col in (1, 2):
        ws.cell(r, col).fill = PatternFill("solid", fgColor=SECTION)
    r += 1
    letter = (
        "Stadt Bern\nEinwohnerdienste, Migration und Fremdenpolizei\nPredigergasse 5, 3011 Bern\n\n"
        "Bern, 2. Dezember 2026\n\nEinladung zur Erfassung der biometrischen Daten\n\n"
        "Sehr geehrte Frau Muster\n\n"
        "Sie haben sich am 28. November 2026 online angemeldet. Für die Ausstellung Ihres Ausländerausweises "
        "(Aufenthaltsbewilligung B, Ausbildung) müssen Ihre biometrischen Daten erfasst werden.\n\n"
        "Bitte vereinbaren Sie bis spätestens 18. Dezember 2026 einen Termin über unser Online-Terminbuchungssystem. "
        "Bringen Sie Ihren gültigen Reisepass und die Immatrikulationsbestätigung mit.\n\n"
        "Gebühr: CHF 95.00, zahlbar vor Ort mit Karte.\n\nFreundliche Grüsse\nEinwohnerdienste Stadt Bern"
    )
    a = ws.cell(r, 1, "Letter text")
    a.font = font(bold=True)
    a.alignment = TOP
    b = ws.cell(r, 2, letter)
    b.font = font()
    b.alignment = TOP
    ws.row_dimensions[r].height = 260
    r += 1
    c = ws.cell(r, 2, "Fictional test letter (made up for this test, not a real letter). Correct answer: book a biometrics appointment online by 18 December 2026; bring passport and enrolment confirmation; fee CHF 95.")
    c.font = font(color=GREY)
    c.alignment = TOP
    ws.row_dimensions[r].height = 28
    ws.page_setup.orientation = "landscape"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


# ---------------------------------------------------------------------------
# Expert interview (BFH International Office coordinators). Made from the
# questions of the first expert interview (20 November 2026).
# ---------------------------------------------------------------------------
EXPERT = [
    ("section", "Before: consent to record and to use the answers (by role, not by name)", None),
    ("item", "Consent to recording and anonymous use given?", "Ethics"),
    ("item", "Participants and their roles (no names in notes or the report)", "Sample"),

    ("section", "1. Role and context (5 min)", None),
    ("q", "What is your role, and which incoming students do you look after?", "Sample, scope"),
    ("q", "Roughly how many incoming students do you have per semester? How many are from the EU or EFTA, and how many from elsewhere?", "Sample, group sizes"),

    ("section", "2. Workload (5 min)", None),
    ("q", "How much of your time goes into answering students' e-mails and preparing information? When in the year is it highest?", "Problem size, value for the office"),
    ("q", "How long does it take to get one student through the whole process, from nomination to the start of studies?", "Problem size, plan timeline"),

    ("section", "3. Students' questions and mistakes (8 min)", None),
    ("q", "Which questions do students ask most often, before and after they arrive?", "Assistant topics, knowledge base"),
    ("q", "What do students most often do wrong, too late, or miss?", "Late-step warnings, plan order"),
    ("q", "Does it happen that a student can't come, or arrives late, because of the visa or another step? Which students?", "Late-step warnings (non-EU)"),

    ("section", "4. Process, deadlines and tools (12 min)", None),
    ("q", "Which tools and channels do you use to inform students (handbook, fact sheets, e-mails, Moodle, websites, sessions)?", "Sources, knowledge base"),
    ("q", "What are the main steps from the acceptance letter to the start of studies, in order?", "Plan order, journey map"),
    ("q", "Which deadlines matter most?", "Deadlines, BFH calendar"),
    ("q", "How does the journey differ between exchange, double degree and regular (full-degree) students?", "Plan rules (degree type)"),
    ("q", "What differs most between EU/EFTA and non-EU students (visa, work, insurance, registration)?", "Plan rules (citizenship)"),
    ("q", "Which rules apply to students who work (hours, waiting period)? What happens if they work more?", "Work rules"),
    ("q", "Where do students register on arrival, and whom do they inform about changes?", "Registration step"),

    ("section", "5. Onboarding questions for the app (5 min)", None),
    ("q", "Which questions (at most five) would you ask a student to work out which path applies to them?", "Onboarding questions"),
    ("q", "When do students get their SWITCH edu-ID and BFH e-mail? Could they sign in to the app with it?", "Login"),

    ("section", "6. Demo feedback (12 min). Show HelvetiStart with a sample student.", None),
    ("q", "Would an app like this reduce your e-mail workload? Why or why not?", "Value for the office"),
    ("q", "First impression: what is useful, and what is missing?", "Solution fit"),
    ("q", "Is anything in the demo plan wrong, missing, or in the wrong order?", "Plan correctness"),
    ("q", "Are there smaller steps worth adding (e.g. a Swiss phone number, Twint)?", "Plan steps"),
    ("q", "Should BFH steps (IS-Academia, modules, Learning Agreement) have their own section?", "Plan structure"),

    ("section", "7. Keeping the information correct (5 min)", None),
    ("q", "How often, and when, do you update your information? Where do the changes come from?", "Source updates"),
    ("q", "Could you share updates with us, so the app stays in line with your material?", "Partnership, source updates"),
    ("q", "What worries you about an app like this (accuracy, liability, one more tool for students)?", "Risks, trust"),

    ("section", "8. Close (3 min)", None),
    ("q", "Anything else we should know? Which material can you share (handbook, student journey, Moodle page)?", "Sources, knowledge base"),

    ("section", "After the session", None),
    ("item", "Best quote (word for word)", "Quotes"),
    ("item", "Surprises / things we did not expect", "Discussion"),
    ("item", "Changes to HelvetiStart, and their status", "Development"),
]


def expert_sheet(wb, session=None):
    """The expert-interview template, or (with a session from filled.py) a filled-in copy."""
    if session:
        ws = wb.create_sheet(session["code"])
        setup_sheet(ws, f"Expert interview: {session['code']}", session["note"], session["header"])
    else:
        ws = wb.create_sheet("Expert TEMPLATE")
        setup_sheet(
            ws,
            "Expert interview (BFH International Office): X__",
            "Duplicate this sheet and rename it to the code (X01, X02, ...). About 55 minutes. Ask sections 1 to 5 before showing "
            "HelvetiStart, then show it with a sample student (section 6). Refer to people by role, not by name.",
        )
    w = Writer(ws, session["answers"] if session else None)
    number = 0
    for kind, text, feeds in EXPERT:
        if kind == "section":
            w.section(text)
        elif kind == "q":
            number += 1
            w.line(number, text, feeds, key=number)
        else:
            w.line(None, text, feeds, key=text)
    w.finish()
    return ws


def findings_sheet(wb, findings):
    """What the user tests found, and what we change: one row per problem."""
    ws = wb.create_sheet("Findings")
    widths = {"A": 5, "B": 46, "C": 40, "D": 11, "E": 46, "F": 14}
    for col, width in widths.items():
        ws.column_dimensions[col].width = width
    ws["A1"] = "User test findings"
    ws["A1"].font = font(size=14, bold=True)
    ws["A2"] = ("One row per problem seen in the sessions. Evidence: participant and transcript time. Severity: High = wrong "
                "information or a task blocked; Medium = slowed down or lowered trust; Low = cosmetic.")
    ws["A2"].font = font(color=GREY)
    labels = ["#", "Finding", "Evidence", "Severity", "Change we will make", "Status"]
    for i, label in enumerate(labels, 1):
        c = ws.cell(4, i, label)
        c.font = font(bold=True, color="FFFFFFFF")
        c.fill = PatternFill("solid", fgColor=NAVY)
        c.alignment = TOP
        c.border = BOX
    severity = DataValidation(type="list", formula1='"High,Medium,Low"', allow_blank=True)
    status = DataValidation(type="list", formula1='"Open,In progress,Done,Won\'t do"', allow_blank=True)
    ws.add_data_validation(severity)
    ws.add_data_validation(status)
    r = 5
    for n, (finding, evidence, level, change, state) in enumerate(findings, 1):
        for col, value in enumerate((n, finding, evidence, level, change, state), 1):
            c = ws.cell(r, col, value)
            c.font = font(bold=(col == 4 and level == "High"))
            c.alignment = TOP
            c.border = BOX
        severity.add(f"D{r}")
        status.add(f"F{r}")
        ws.row_dimensions[r].height = row_height(max((finding, change), key=len), 44)
        r += 1
    r += 1
    ws.cell(r, 2, "High").font = font(bold=True)
    ws.cell(r, 3, f'=COUNTIF(D5:D{r - 2},"High")').font = font(bold=True)
    for label, offset in (("Medium", 1), ("Low", 2), ("Open", 3)):
        ws.cell(r + offset, 2, label).font = font(bold=True)
        column = "F" if label == "Open" else "D"
        ws.cell(r + offset, 3, f'=COUNTIF({column}5:{column}{r - 2},"{label}")').font = font(bold=True)
    for row in range(r, r + 4):
        ws.cell(row, 3).fill = PatternFill("solid", fgColor=RESULT)
        ws.cell(row, 3).border = BOX
    ws.freeze_panes = "A5"
    ws.page_setup.orientation = "landscape"
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def simple_guide(wb, title, lines, sheets):
    """A short first sheet: what the workbook holds and how to fill it in."""
    ws = wb.active
    ws.title = "Guide"
    ws.column_dimensions["A"].width = 120
    ws["A1"] = title
    ws["A1"].font = font(size=14, bold=True)
    r = 3
    for line in lines:
        c = ws.cell(r, 1, line)
        c.font = font(bold=line.endswith(":"))
        c.alignment = TOP
        r += 1
    r += 1
    ws.cell(r, 1, "Sheets:").font = font(bold=True)
    r += 1
    for name, about in sheets:
        ws.cell(r, 1, f"• {name}: {about}").font = font()
        r += 1


def save(wb, folder, name):
    os.makedirs(os.path.join(OUT_DIR, folder), exist_ok=True)
    path = os.path.join(OUT_DIR, folder, name)
    wb.save(path)
    print("saved", path)


def main():
    import filled

    # Students
    wb = Workbook()
    sheets = [interview_sheet(wb, g) for g in ("W", "E", "N")]
    for session in filled.STUDENT_INTERVIEWS:
        interview_sheet(wb, session["group"], session)
    guide_sheet(wb, sheets, [(s["code"], GROUPS[s["group"]], s["date"], s["summary"]) for s in filled.STUDENT_INTERVIEWS])
    save(wb, "students", "HelvetiStart_Student_Interviews.xlsx")

    # User tests
    wb = Workbook()
    simple_guide(
        wb,
        "HelvetiStart user tests: how to use this workbook",
        [
            "A separate session after the interviews, about 30 minutes: six tasks with think-aloud, then the questionnaire.",
            "Duplicate 'User test TEMPLATE' for each participant and rename it to the code (T01, T02, ...), the participant number the app shows.",
            "Write only in the yellow cells. Note whether each task was done alone, with help or not at all, and where they got stuck. Time is not measured.",
            "The questionnaire (SUS, TAM, trust, problem fit) is also in the app behind 'Feedback'. Don't ask the trust questions out loud as well; "
            "if you did, note both and use the spoken answer.",
            "Freeze the app version before a session: no pushes or restarts while someone is testing.",
            "Every problem seen goes into 'Findings', with the participant code and transcript time.",
            "",
            "Ideas for more tasks (swap one in for variety, or use in a second round):",
            "• Find a step you are already late for. What does the app tell you to do?",
            "• Show me only the BFH steps. How many are done?",
            "• Find out how HelvetiStart checks its information.",
            "• Ask a follow-up to your first question: 'Where can I check that?'",
            "• Share a photo of a letter in the chat (not only a file). Does it read it correctly?",
            "• Ask about something the app can't know (e.g. a rule for another canton). Does it say so?",
            "• Use the app on your phone: find your next step and open it.",
            "• Close the app and open it again. Is everything still there (plan, done steps, documents)?",
        ],
        [("User test TEMPLATE", "the empty session sheet"), ("Test materials", "scenario cards and the sample letter")]
        + [(s["code"], s["summary"]) for s in filled.USER_TESTS]
        + [("Findings", "the problems found, and the changes we make")],
    )
    user_test_sheet(wb)
    materials_sheet(wb)
    for session in filled.USER_TESTS:
        user_test_sheet(wb, session)
    findings_sheet(wb, filled.FINDINGS)
    save(wb, "user-tests", "HelvetiStart_User_Tests.xlsx")

    # Experts
    wb = Workbook()
    simple_guide(
        wb,
        "HelvetiStart expert interviews: how to use this workbook",
        [
            "Interviews with the people who guide incoming students (BFH International Office), about 55 minutes.",
            "Duplicate 'Expert TEMPLATE' for each interview and rename it to the code (X01, X02, ...). Refer to people by role, not by name.",
            "Sections 1 to 5 come before you show HelvetiStart; section 6 is feedback on a demo with a sample student.",
            "Answers are summaries with the transcript time [mm:ss]; text in single quotes is word for word.",
        ],
        [("Expert TEMPLATE", "the empty interview sheet")] + [(s["code"], s["summary"]) for s in filled.EXPERT_INTERVIEWS],
    )
    expert_sheet(wb)
    for session in filled.EXPERT_INTERVIEWS:
        expert_sheet(wb, session)
    save(wb, "experts", "HelvetiStart_Expert_Interviews.xlsx")


main()
