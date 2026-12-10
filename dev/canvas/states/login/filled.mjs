import { ana } from "../_shared/people.mjs";

// State of the frame "Sign in": typed in, not sent yet.
export default {
  title: "Filled",
  start: "/login.html",
  steps: [
    { fill: "Email", value: ana.email },
    { fill: "Password", value: "correct-horse-battery" },
  ],
};
