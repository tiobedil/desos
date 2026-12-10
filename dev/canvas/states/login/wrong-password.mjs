import { ana, wrongPassword } from "../_shared/people.mjs";

// State of the frame "Sign in": sent with a wrong password; the server refuses it.
export default {
  title: "Wrong password",
  start: "/login.html",
  mocks: [{ method: "POST", url: "/api/login", status: 401, body: { error: wrongPassword } }],
  steps: [
    { fill: "Email", value: ana.email },
    { fill: "Password", value: "hunter2" },
    { click: "Sign in" },
    { waitFor: "do not match" },
  ],
};
