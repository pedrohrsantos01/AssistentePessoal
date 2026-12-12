// Metro must resolve the same variant as the installed development client, so `pnpm start` takes
// its variables from the EAS `development` profile instead of repeating them.
// EXPO_NO_TYPESCRIPT_SETUP keeps `expo start` from rewriting the project's tsconfig.json.
export function devClientEnv(eas,env) {
 return {...env,...eas.build.development.env,EXPO_NO_TYPESCRIPT_SETUP:'1'};
}
