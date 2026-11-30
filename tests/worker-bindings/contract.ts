// Wrangler infers all keys present in the CI .dev.vars fixture as required.
// The application can omit optional secrets locally. Compare their value
// types when configured, along with every resource binding, in both directions.
type AppBindings = Required<CloudflareEnv>;
type MatchesBothWays<Generated extends AppBindings, App extends Env> = [Generated, App];
export type BindingContract = MatchesBothWays<Env, AppBindings>;
