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
      pname = "pi-web-access";
      src = inputs.pi-web-access;
      npmDepsHash = "sha256-kmyoh7lvHssAhSBU2qKqk9ElGgm6Z5BZUtBjy1+hri4=";
    })
  ];

  # 全agent共通のskill: SKILL.md を持つディレクトリ
  skills = [
    # ./skills/foo
  ];
}
