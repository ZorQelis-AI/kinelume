# Contributing

Issues and pull requests are welcome. For anything larger than a fix, open an issue first.

```powershell
pnpm install
```

```powershell
pnpm run build
```

```powershell
pnpm run typecheck
```

```powershell
pnpm test
```

- The tests need Chrome or Edge and FFmpeg. `pnpm run test:unit` runs those that need neither.
- A defect gets a test that fails without the fix. Pictures are tested by their pixels, sound by its levels.
- `src/` newer than `dist/` makes the command line run the TypeScript sources, which start slower: build before you time anything.
- The skill in `skills/kinelume` is tested against the source. A new export, finding, option or component needs its line there.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the contracts between the parts, [DESIGN.md](DESIGN.md) the reasons.
- Security problems: see [SECURITY.md](SECURITY.md), not a public issue.
