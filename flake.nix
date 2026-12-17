{
  description = "A simple nix flake for agents configurations. such as pi extensions and skills";

  inputs = {
    nixpkgs.url = "https://channels.nixos.org/nixpkgs-unstable/nixexprs.tar.zst";

    omp-throughput = {
      url = "github:kajeagentspi/omp-throughput";
      flake = false;
    };
    pi-better-render = {
      url = "github:JeffeyChou/pi-better-render";
      flake = false;
    };
    pi-subagents = {
      url = "github:tintinweb/pi-subagents";
      flake = false;
    };
    pi-web-access = {
      url = "github:nicobailon/pi-web-access";
      flake = false;
    };

    anthropic-skills = {
      url = "github:anthropics/skills";
      flake = false;
    };
    mattpocock-skills = {
      url = "github:mattpocock/skills";
      flake = false;
    };
    superpowers = {
      url = "github:obra/superpowers";
      flake = false;
    };
    vercel-labs-skills = {
      url = "github:vercel-labs/skills";
      flake = false;
    };
  };

  outputs =
    inputs:
    let
      inherit (inputs.nixpkgs) lib;

      normalize =
        entry:
        if lib.isDerivation entry then
          lib.nameValuePair (entry.pname or entry.name) entry
        else if entry ? path then
          lib.nameValuePair entry.name entry.path
        else
          lib.nameValuePair (builtins.unsafeDiscardStringContext (baseNameOf entry)) entry;

      toAttrs =
        kind: entries:
        let
          pairs = map normalize entries;
          names = map (p: p.name) pairs;
        in
        lib.throwIfNot (lib.allUnique names) "list.nix: duplicate name in ${kind}: ${toString names}" (
          lib.listToAttrs pairs
        );

      resourcesFor = pkgs: lib.mapAttrs toAttrs (import ./list.nix { inherit inputs pkgs; });

      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];

      forAllSystems = f: lib.genAttrs systems (system: f inputs.nixpkgs.legacyPackages.${system});
    in
    {
      lib = { inherit resourcesFor; };

      homeModules.default = import ./module.nix { inherit resourcesFor; };

      packages = forAllSystems (
        pkgs:
        let
          resources = resourcesFor pkgs;
        in
        {
          default = pkgs.linkFarm "agent-config" {
            extensions = pkgs.linkFarm "pi-extensions" resources.piExtensions;
            skills = pkgs.linkFarm "agent-skills" resources.skills;
          };
        }
      );

      checks = forAllSystems (pkgs: {
        resources =
          pkgs.runCommand "check-agent-config"
            { root = inputs.self.packages.${pkgs.stdenv.hostPlatform.system}.default; }
            ''
              shopt -s nullglob
              fail=0
              err() { echo "error: $1" >&2; fail=1; }

              for s in "$root"/skills/*; do
                name=$(basename "$s")
                if [ ! -f "$s/SKILL.md" ]; then err "skill $name: no SKILL.md"; continue; fi
                frontmatter=$(tr -d '\r' < "$s/SKILL.md" | awk 'NR==1{if ($0 !~ /^---[[:space:]]*$/) exit; next} /^---[[:space:]]*$/{exit} {print}')
                if [ -z "$frontmatter" ]; then err "skill $name: missing YAML frontmatter"; continue; fi
                fm_name=$(printf '%s\n' "$frontmatter" | sed -n 's/^name:[[:space:]]*//p' | head -n1 | sed 's/[[:space:]]*$//; s/^"\(.*\)"$/\1/; s/^'\'''\(.*\)'\'''$/\1/')
                [ "$fm_name" = "$name" ] || err "skill $name: frontmatter name differs from directory name (got: '$fm_name')"
                printf '%s\n' "$frontmatter" | grep -q '^description:' || err "skill $name: no description"
              done

              for e in "$root"/extensions/*; do
                name=$(basename "$e")
                if [ -d "$e" ]; then
                  [ -f "$e/index.ts" ] || [ -f "$e/index.js" ] || [ -f "$e/package.json" ] \
                    || err "extension $name: no index.ts, index.js or package.json"
                else
                  case "$name" in
                    *.ts | *.js) [ -f "$e" ] || err "extension $name: missing" ;;
                    *) err "extension $name: not a .ts/.js file or a directory" ;;
                  esac
                fi
              done

              [ "$fail" = 0 ] && touch "$out"
            '';
      });

      formatter = forAllSystems (
        pkgs:
        pkgs.nixfmt-tree.override {
          settings.tree-root-file = "flake.nix";
        }
      );
    };
}
