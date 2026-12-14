import { Redirect } from "expo-router";

/**
 * Deep link target for `cadence://agent` from the native keyboard extension.
 * Routes directly to the Agentic Keyboard workspace.
 */
export default function AgentDeepLink() {
  return <Redirect href="/(app)/(tabs)/magic-edit" />;
}
