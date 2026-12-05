# Finding LOOK features

Run **`lk`** for the searchable command picker. Type `lktl`, `fortune`, `museum`,
`books`, `mix`, or another feature name. Enter browses command forms; Tab opens
options/help. Selecting a form puts it into the shell for editing, rather than
executing it. `l` and the other file shortcuts keep their existing behavior.

- `lk help lktl`: They Live curtain, PIN setup, unlock and the CRT ending.
- `lk help mix`: Mercury Mix, sample keys, scratch marks and USB MIDI setup.
- `lk help books`: local library and Gutenberg discovery, including parser options.
- `lk print --help`: current printer actions, including `fortune-cookie`.
- `lk commands`: searchable command forms; `lk command-audit`: registry summary.
- `lk doc` / `lk help all` / `man lk`: full offline reference.
- `lk <Tab>`: shell completion of command names; subsequent Tab completes known
  actions/options, with specialized printer, host, file and directory completion.

`lk lktl` starts the They Live PIN curtain; `lk unlock` ends it. `lk lock` opens
settings. Signal and Albert accept `/lktl`. Details: [Curtains](CURTAIN.md).
Mercury Mix's browser controls are documented in [Mercury Mix](MERCURY-MIX.md).

## Keeping discovery current

The registry in `look/lk`, dispatch branches, printed usage, and selected module
argument parsers feed `tools/command_reference.py`. It generates the command
forms, per-command help, reference, man page, tldr examples, top-level completion
catalog and completion installer. Existing context-sensitive completion handlers
remain responsible for detailed argument values. Generated catalog actions and
flags supplement those handlers so older lists cannot hide newly registered ones.

After adding a feature:

1. Add a clear command form, arguments and purpose to `_COMMANDS` in `look/lk`.
2. Document interactive controls in its feature guide. Changes to Curtain and
   Mercury Mix guides also flow into the full offline reference.
3. For a separate argument parser, register its module in `SURFACE_PARSERS`.
   Parsing is static: building documentation never executes a tool. Suppressed
   internal arguments stay hidden.
4. Keep specialized completion for structured values such as printers and paths.
   The generated fallback suggests known actions and flags, not arbitrary values.
5. Run `python3 tools/command_reference.py`, then
   `python3 tools/command_reference.py --check` and the command discovery tests.

Chat history and release notes help identify forgotten features; the executable
code determines whether a capability exists. This audit does not establish that
every interactive key or every tool's deeper argument grammar is represented.

## Existing installations

Fresh installs receive shell completion through the installer. A runtime update
also provides the current completion installer. Review/apply it with
`lk print completion --confirm`, then open a new shell. The existing completion
script is backed up when it changes; user shell configuration is preserved.
