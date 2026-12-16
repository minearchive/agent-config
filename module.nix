# Home Manager module
{ resourcesFor }:
{
  _file = ./module.nix;
  key = ./module.nix;
  imports = [
    (
      {
        config,
        lib,
        pkgs,
        ...
      }:
      let
        cfg = config.programs.agent-config;
        resources = resourcesFor pkgs;

        link =
          dir: entries:
          let
            cleanDir = lib.removeSuffix "/" dir;
          in
          lib.mapAttrs' (name: path: lib.nameValuePair "${cleanDir}/${name}" { source = path; }) entries;
      in
      {
        options.programs.agent-config = {
          enable = lib.mkEnableOption "shared agent skills and pi extensions";

          skillDirs = lib.mkOption {
            type = lib.types.listOf lib.types.str;
            default = [
              ".agents/skills" # pi, Codex, OpenCode
              ".claude/skills" # Claude Code
            ];
            description = "Directories, relative to the home directory, that receive every skill.";
          };

          piExtensionDir = lib.mkOption {
            type = lib.types.str;
            default = ".pi/agent/extensions";
            description = "Directory, relative to the home directory, that receives every pi extension.";
          };
        };

        config = lib.mkIf cfg.enable {
          home.file = lib.mkMerge (
            [ (link cfg.piExtensionDir resources.piExtensions) ]
            ++ map (dir: link dir resources.skills) (lib.unique (map (lib.removeSuffix "/") cfg.skillDirs))
          );
        };
      }
    )
  ];
}
