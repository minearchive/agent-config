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
{
  # piのextension: 単体の .ts/.js か、index.ts / package.json を持つディレクトリ
  piExtensions = [
    # ./extensions/foo.ts
  ];

  # 全agent共通のskill: SKILL.md を持つディレクトリ
  skills = [
    # ./skills/foo
  ];
}
