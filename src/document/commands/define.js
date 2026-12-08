// How a command is written down. One definition gives the command everything: what it does, what it takes (checked
// before it runs, in words the caller can act on), and the line `tio-canvas schema` prints for an agent.
import { DocumentError } from "../format.js";

/**
 * A command:
 *   name      "group.verb"
 *   summary   what it does, one sentence
 *   ui        what a person does on the canvas to get the same result (the parity test checks every row of the guide has one)
 *   args      { name: { type, required, description, enum, min, max, default } }
 *   run(context, args)  returns what it made or changed (plain data)
 * Types: string, number, integer, boolean, ref (one object), refs (a list of objects), object, array.
 */
export const command = spec => Object.freeze({ group: spec.name.split(".")[0], args: {}, ...spec });

const typeCheck = {
  string: v => typeof v === "string",
  number: v => typeof v === "number" && Number.isFinite(v),
  integer: v => Number.isInteger(v),
  boolean: v => typeof v === "boolean",
  ref: v => typeof v === "string" && v.length > 0,
  refs: v => Array.isArray(v) && v.length > 0 && v.every(item => typeof item === "string" && item.length > 0),
  object: v => v !== null && typeof v === "object" && !Array.isArray(v),
  array: v => Array.isArray(v),
};
const expected = { string: "a string", number: "a number", integer: "a whole number", boolean: "true or false", ref: "an object name or key (a string)", refs: "a list of at least one object name or key", object: "an object", array: "a list" };

/** Checks and completes a command's arguments, or throws a DocumentError saying which one is wrong and what is allowed. */
export function checkArgs(spec, given = {}) {
  if (given === null || typeof given !== "object" || Array.isArray(given)) throw new DocumentError(`${spec.name} takes its arguments as an object.`);
  const known = Object.keys(spec.args);
  const unknown = Object.keys(given).filter(name => !known.includes(name) && !["as", "command"].includes(name));
  if (unknown.length) throw new DocumentError(`${spec.name} has no argument ${unknown.map(name => `"${name}"`).join(", ")}. It takes: ${known.join(", ") || "nothing"}.`);
  const result = {};
  for (const [name, rule] of Object.entries(spec.args)) {
    let value = given[name];
    if (value === undefined && rule.default !== undefined) value = rule.default;
    if (value === undefined || value === null) {
      if (rule.required) throw new DocumentError(`${spec.name} needs "${name}" (${expected[rule.type] ?? rule.type}${rule.description ? `: ${rule.description}` : ""}).`);
      continue;
    }
    if (!typeCheck[rule.type]?.(value)) throw new DocumentError(`${spec.name}: "${name}" must be ${expected[rule.type] ?? rule.type}.`);
    if (rule.enum && !rule.enum.includes(value)) throw new DocumentError(`${spec.name}: "${name}" must be one of ${rule.enum.join(", ")}.`);
    if (typeof value === "number" && ((rule.min !== undefined && value < rule.min) || (rule.max !== undefined && value > rule.max))) throw new DocumentError(`${spec.name}: "${name}" must be between ${rule.min ?? "-∞"} and ${rule.max ?? "∞"}.`);
    result[name] = value;
  }
  return result;
}

/** What `schema` prints for one command. */
export const describeCommand = spec => ({
  name: spec.name, summary: spec.summary, ui: spec.ui,
  args: Object.fromEntries(Object.entries(spec.args).map(([name, rule]) => [name, { type: rule.type, ...(rule.required ? { required: true } : {}), ...(rule.enum ? { enum: rule.enum } : {}), ...(rule.min !== undefined ? { min: rule.min } : {}), ...(rule.max !== undefined ? { max: rule.max } : {}), ...(rule.default !== undefined ? { default: rule.default } : {}), description: rule.description }])),
  ...(spec.returns ? { returns: spec.returns } : {}),
});
