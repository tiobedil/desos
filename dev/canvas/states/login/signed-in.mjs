import { ana } from "../_shared/people.mjs";

// State of the frame "Sign in": a correct sign-in, which lands on the account page.
export default {
  title: "Signed in",
  start: "/login.html",
  mocks: [
    { method: "POST", url: "/api/login", status: 200, body: { ok: true }, delay: 300 },
    { method: "GET", url: "/api/me", status: 200, body: ana },
    { method: "POST", url: "/api/logout", status: 204 },
  ],
  steps: [
    { fill: "Email", value: ana.email },
    { fill: "Password", value: "correct-horse-battery" },
    { click: "Sign in" },
    { waitFor: "Hi, Ana" },
  ],
};
