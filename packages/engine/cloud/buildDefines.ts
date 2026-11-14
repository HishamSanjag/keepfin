// Cloud client ids come from the build configuration (public values, not secrets; dev-docs/plans/KEEPFIN-CLOUD-SPEC.md section 3).
// A variable that is set when the build runs is written into the bundle; one that is not stays a runtime lookup, so a development
// run can still set it in its environment. The Google desktop client secret is not confidential (spec 7.2): PKCE protects the sign-in.
export const cloudDefines: Record<string, string> = {}
for (const name of ['KEEPFIN_GOOGLE_CLIENT_ID', 'KEEPFIN_GOOGLE_CLIENT_SECRET', 'KEEPFIN_MS_CLIENT_ID', 'KEEPFIN_DROPBOX_APP_KEY']) {
  const value = process.env[name]?.trim()
  if (value) cloudDefines[`process.env.${name}`] = JSON.stringify(value)
}
