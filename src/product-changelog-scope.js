// The names of the scopes of the product change log (see product-changelog.js): no file, no Node, so a page of the browser can use them too.

export const GLOBAL = "global";
export const pageScope = id => `page:${id}`;
export const stateScope = (page, name) => `state:${page}/${name}`;
/** What a scope is: { kind: "global" } | { kind: "page", page } | { kind: "state", page, name } | null when it is none of them. */
export function parseScope(scope) {
  if (scope === GLOBAL) return { kind: "global" };
  if (typeof scope !== "string") return null;
  if (scope.startsWith("page:") && scope.length > 5) return { kind: "page", page: scope.slice(5) };
  if (scope.startsWith("state:")) {
    const rest = scope.slice(6), cut = rest.lastIndexOf("/");
    if (cut > 0 && cut < rest.length - 1) return { kind: "state", page: rest.slice(0, cut), name: rest.slice(cut + 1) };
  }
  return null;
}
