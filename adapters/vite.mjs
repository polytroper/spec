import { createSpecMiddleware } from "./node.mjs"

/**
 * Vite dev-server plugin mounting the project's spec KB under /~spec/.
 * Dev-only (configureServer is never invoked during production builds).
 */
export function specVitePlugin({
  rootDir = process.cwd(),
  basePath = "/~spec",
  appHref = "/",
  autoSync = true,
} = {}) {
  return {
    name: "spec-kb-dev",
    apply: "serve",
    configureServer(server) {
      const middleware = createSpecMiddleware({ rootDir, basePath, appHref, autoSync })
      server.middlewares.use((req, res, next) => middleware(req, res, next))
    },
  }
}
