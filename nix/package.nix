# buildNpmPackage derivation for ircc-whatsapp-bot.
#
# Dependencies come from nixpkgs' `importNpmLock`, which fetches each package
# against the integrity hash package-lock.json already carries. The lockfile is
# the one source of truth: no separate dependency hash to recompute when
# Dependabot bumps it (same route as ismailkattakath/userscripts' flake).
#
# `sharp` (a transitive dep, pulled in by @whiskeysockets/baileys for
# link-preview/sticker image handling) normally downloads a prebuilt libvips
# binary in its postinstall — that needs network, which the Nix build sandbox
# forbids. `--build-from-source` makes it compile against nixpkgs' own `vips`
# instead (the standard nixpkgs fix for sharp-based packages).
{
  buildNpmPackage,
  importNpmLock,
  nodejs,
  vips,
  pkg-config,
  python3,
}:
let
  npmRoot = ../.;
in
buildNpmPackage {
  pname = "ircc-whatsapp-bot";
  version = "0.1.0";
  src = npmRoot;

  npmDeps = importNpmLock {
    inherit npmRoot;
    # libsignal is Baileys' git dependency. The lockfile records it as
    # `git+ssh://git@github.com/...#<rev>` with no integrity, and CI has no
    # SSH key for GitHub, so fetch it over https instead (fetchGit, at eval). Only the URL is
    # overridden: importNpmLock still takes the rev from the lockfile's `#<rev>`,
    # so a lockfile bump moves it with no edit here.
    fetcherOpts."node_modules/libsignal".url = "https://github.com/whiskeysockets/libsignal-node.git";
  };
  # `npmHooks.npmConfigHook` cannot read importNpmLock's output (nixpkgs doc,
  # javascript.section.md § importNpmLock).
  inherit (importNpmLock) npmConfigHook;

  # No "build" script in package.json — plain JS, nothing to bundle.
  dontNpmBuild = true;

  # The install hook's offline `npm prune --omit=dev` reads the ORIGINAL
  # lockfile, whose libsignal entry is a git URL npm cannot resolve offline
  # (ENOTCACHED). Skipping it drops nothing: package.json declares no
  # devDependencies and no lockfile entry is `"dev": true`.
  dontNpmPrune = true;

  nativeBuildInputs = [
    pkg-config
    python3
  ];
  buildInputs = [ vips ];
  npmFlags = [ "--build-from-source" ];

  inherit nodejs;

  meta = {
    description = "WhatsApp bot answering Canadian immigration questions, grounded in official IRCC content via a Cloudflare AI Search RAG store";
    homepage = "https://github.com/kattakath/ircc-whatsapp-bot";
    mainProgram = "ircc-whatsapp-bot";
  };
}
