// Whether the chat may also use BFH's model, for the privacy notes (set by App).

import { createContext } from "react";

/**
 * The AI runs on HelvetiStart's own server (the developer's; server/src/llm.ts).
 * bfhChat: whether the chat may also use BFH's model (option B). The privacy
 * notes name it. Off until the server says otherwise.
 */
export const AiHost = createContext<{ bfhChat: boolean }>({ bfhChat: false });
