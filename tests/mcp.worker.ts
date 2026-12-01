import { createApp, type GuanlanEnv } from "../src/app";
import production from "../src/index";
import { createFixtureVerifier } from "../src/mcp/auth";
import { createMcpRuntime } from "../src/mcp/runtime";
import { CLOUD_AUTH_TOKEN_ISSUER } from "../src/mcp/config";
import { FIXTURE_TOKENS } from "./mcp-fixtures";

const app = createApp({
  resolveMcpRuntime: env => createMcpRuntime(env, {
    verifier: createFixtureVerifier(FIXTURE_TOKENS, {
      issuer: CLOUD_AUTH_TOKEN_ISSUER,
      audience: env.MCP_RESOURCE_URL ?? "",
    }),
  }),
});

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: GuanlanEnv, ctx: ExecutionContext) {
    // Only the identity verifier is substituted; exercise real collection.
    await production.scheduled(event, env, ctx);
  },
};
