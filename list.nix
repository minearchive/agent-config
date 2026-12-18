# 配布するリソースの一覧。ここに1行足すだけで全agentに入る。
#
# 各要素は次のどちらか:
#   ./skills/foo                        パス(名前は末尾の "foo")
#   { name = "foo"; path = ...; }       名前を明示(リポジトリのルートを使うときなど)
#
# 外部リポジトリは flake.nix の inputs に `flake = false` で足して
#   "${inputs.some-repo}/skills/foo"
# のように参照する。npm依存のあるextensionは pkgs.buildNpmPackage の結果を渡す。
{ inputs, pkgs }:
let
  mkNpmExtension =
    {
      pname,
      src,
      npmDepsHash,
    }:
    pkgs.buildNpmPackage {
      inherit pname src npmDepsHash;
      version = (builtins.fromJSON (builtins.readFile "${src}/package.json")).version;
      dontNpmBuild = true;
      npmFlags = [ "--omit=dev" ];
      installPhase = ''
        runHook preInstall
        mkdir -p "$out"
        cp -r . "$out"
        runHook postInstall
      '';
    };
in
{
  # piのextension: 単体の .ts/.js か、index.ts / package.json を持つディレクトリ
  piExtensions = [
    ./extensions/alias.ts
    ./extensions/compact-bash.ts
    ./extensions/image-limits.ts

    "${inputs.omp-throughput}/extensions/throughput.ts"
    (mkNpmExtension {
      pname = "pi-better-render";
      src = inputs.pi-better-render;
      npmDepsHash = "sha256-HeSW1vErSVLSCBzqRJGtUwhcuE40uhthzkb8qFlxxhU=";
    })
    (mkNpmExtension {
      pname = "pi-subagents";
      src = inputs.pi-subagents;
      npmDepsHash = "sha256-yE7UXUlBXEKaexmRkWcOZn8n2BrLS+CPa9bfV5ArQ8U=";
    })
    (mkNpmExtension {
      pname = "pi-swarm";
      src = inputs.pi-swarm;
      npmDepsHash = "sha256-sphWF3s84BR56PIlUUBW8RMNdudXWZnW3uVuxRFgp9Q=";
    })
    (mkNpmExtension {
      pname = "pi-web-access";
      src = inputs.pi-web-access;
      npmDepsHash = "sha256-kmyoh7lvHssAhSBU2qKqk9ElGgm6Z5BZUtBjy1+hri4=";
    })
  ];

  # 全agent共通のskill: SKILL.md を持つディレクトリ
  skills = [
    # ./skills/foo

    # anthropics/skills (公式)
    "${inputs.anthropic-skills}/skills/skill-creator"
    "${inputs.anthropic-skills}/skills/mcp-builder"
    "${inputs.anthropic-skills}/skills/docx"
    "${inputs.anthropic-skills}/skills/pdf"

    # mattpocock/skills
    "${inputs.mattpocock-skills}/skills/productivity/grill-me"

    # vercel-labs/skills
    "${inputs.vercel-labs-skills}/skills/find-skills"

    # obra/superpowers
    # using-superpowers は「どんな発話でも必ずskillを呼べ」と強制するため除外。
    # diagnosing-superpowers は superpowers 自体の不具合調査用なので除外。
    # 必要になったらこの一覧に1行足すだけ。
    "${inputs.superpowers}/skills/brainstorming"
    "${inputs.superpowers}/skills/dispatching-parallel-agents"
    "${inputs.superpowers}/skills/executing-plans"
    "${inputs.superpowers}/skills/finishing-a-development-branch"
    "${inputs.superpowers}/skills/receiving-code-review"
    "${inputs.superpowers}/skills/requesting-code-review"
    "${inputs.superpowers}/skills/subagent-driven-development"
    "${inputs.superpowers}/skills/systematic-debugging"
    "${inputs.superpowers}/skills/test-driven-development"
    "${inputs.superpowers}/skills/using-git-worktrees"
    "${inputs.superpowers}/skills/verification-before-completion"
    "${inputs.superpowers}/skills/writing-plans"
    "${inputs.superpowers}/skills/writing-skills"
  ];
}
