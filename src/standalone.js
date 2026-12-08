// A small server for the canvas alone, for when a program needs to look at it and the project's own dev server is not
// running: it serves /canvas (the page, the project's config, components, the layouts and document API). The project's
// pages are not served here, so a page's frame is empty; components are drawn, they come from the canvas host.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".json": "application/json" };

/** Starts it on a free port. Returns { url, stop() }. `host` is what createCanvasHost gave. */
export async function startStandalone(host) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://x").pathname);
      if (await host.layoutsApi(request, response)) return;
      if (pathname === "/canvas") { response.writeHead(302, { location: "/canvas/" }).end(); return; }
      if (!pathname.startsWith("/canvas/")) { response.writeHead(404, { "content-type": "text/plain" }).end("This is the canvas alone; the project's pages are not served here."); return; }
      const { directory, localPath, project, component } = host.locate(pathname);
      if (component) { response.writeHead(200, { "content-type": TYPES[".js"] }).end(await host.componentModule(component)); return; }
      if (project) { response.writeHead(200, { "content-type": TYPES[".js"] }).end(await host.projectModule()); return; }
      let file = path.join(directory, localPath === "/" || localPath === "" ? "index.html" : localPath);
      if (!file.startsWith(directory)) throw new Error("outside");
      if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
      let body = await readFile(file);
      // A page that is framed gets the bridge, as a project's server would add it.
      response.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      if (!response.headersSent) response.writeHead(404, { "content-type": "text/plain" });
      response.end("Not found");
    }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  return { url: `http://localhost:${port}`, stop: () => new Promise(resolve => { server.closeAllConnections?.(); server.close(resolve); }) };
}
