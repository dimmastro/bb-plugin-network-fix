# Publishing checklist

Do not publish before a real test on bb 0.52.x with IPv6 enabled.

## Verify locally

- Run `npm test` with Node 20.20+, 22 and/or 24.
- Use the target version of BB's installed CLI: `bb plugin build`.
- Install the local directory and check `bb plugin list` and status.
- With the system IPv6 setting restored, send multiple Codex messages through Account Pooler.
- Try both Balanced and IPv4 first if needed; observe Account Pooler logs.
- Test persisted settings across a full app restart.
- Change to System defaults, disable and re-enable; confirm rollback.
- Confirm that the plugin does not break other server-side network operations.

## GitHub + community marketplace

1. Create a new public GitHub repository (not a fork), e.g.
   `bb-plugin-network-fix`. Keep the manifest at its root.
2. Review the license/copyright and README. Add the repo URL to package.json
   if desired. Do not commit user credentials, bb data, logs or `dist/`.
3. In GitHub repo settings add the topic `bb-plugin`.
4. Commit the source and push it to your repository, for example:

```bash
git init
git add .
git commit -m "Initial Network Fix plugin"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/bb-plugin-network-fix.git
git push -u origin main
```

5. Run `bb plugin publish --check` from the root, review its findings and
   follow its instructions. Some catalog checks require the public repo/topic/tag.
6. Tag and push the stable release only after it is verified:

```bash
git tag -a v0.1.0 -m "Network Fix 0.1.0"
git push origin v0.1.0
```

7. Re-run the publishing check and confirm the listing in
   https://getbb.app/marketplace. The crawler periodically discovers eligible
   public releases. The listing is not an official BB review.
8. Direct Git install (replace the username):

```bash
bb plugin install git:https://github.com/YOUR-USERNAME/bb-plugin-network-fix.git@v0.1.0
```

Do not retag a published version. For a fix, bump package.json and release
a new tag. If the marketplace rejects the plugin's identifier as already
claimed, choose a unique name consistently before publication.

Official distribution guide:
https://github.com/get-bb/bb/blob/desktop-v0.52.0/plugins/bb-guide/skills/bb-plugin-authoring/references/distribution.md
