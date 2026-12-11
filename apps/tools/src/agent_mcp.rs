//! The MCP servers `raea skills install` offers an agent (docs/skills.feature SK11): `blender`, which drives a running
//! Blender through the MCP for Blender add-on (`raea setup blender` installs it), and `forma`, forma's own server for
//! modelling hard-surface parts in a few lines (integrations/forma/specs/forma.feature FM6). Each agent keeps MCP servers in its own place;
//! a server already registered under the name is left as the person set it.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;

/// An MCP server raea offers: its name, the program, its arguments.
pub struct Server {
    pub name: &'static str,
    pub cmd: &'static str,
    pub args: Vec<String>,
}

/// The servers raea offers. Each is fetched by its runner when an agent first starts it, so nothing is installed here:
/// blender by uv's uvx, forma (GPL-3.0-or-later, its own program) by npm's npx at the version raea is tested with.
/// Windows starts npx through cmd, as npx there is a .cmd script.
pub fn servers() -> Vec<Server> {
    let forma = ["-y".to_string(), "-p".into(), format!("forma-3d@{}", raea_app_forma::VERSION), "forma-3d-mcp".into()];
    let (cmd, args) = if cfg!(windows) { ("cmd", ["/c".to_string(), "npx".into()].into_iter().chain(forma).collect()) } else { ("npx", forma.to_vec()) };
    vec![Server { name: "blender", cmd: "uvx", args: vec!["mcp-for-blender".into()] }, Server { name: "forma", cmd, args }]
}

type R<T> = Result<T, String>;

/// The person's home folder (HOME, or USERPROFILE on Windows).
pub fn user_home() -> R<PathBuf> {
    raea_io_home::user_home().ok_or_else(|| "no home folder (HOME)".into())
}

/// The JSON file holding `mcpServers` for agents configured that way (Kimi Code, Gemini CLI, Claude Code's own file).
fn json_file(agent: &str) -> R<Option<PathBuf>> {
    let h = user_home()?;
    Ok(match agent {
        "claude" => Some(h.join(".claude.json")),
        "kimi" => Some(std::env::var_os("KIMI_CODE_HOME").filter(|v| !v.is_empty()).map(PathBuf::from).unwrap_or_else(|| h.join(".kimi-code")).join("mcp.json")),
        "gemini" => Some(h.join(".gemini/settings.json")),
        _ => None,
    })
}

/// Adds a server to a JSON config's `mcpServers` unless one of its name is there; true when it added.
pub fn add_json(path: &Path, sv: &Server) -> R<bool> {
    let mut doc: Value = match std::fs::read_to_string(path) {
        Ok(t) if !t.trim().is_empty() => serde_json::from_str(&t).map_err(|e| format!("{}: {e}", path.display()))?,
        _ => json!({}),
    };
    let servers = doc.as_object_mut().ok_or_else(|| format!("{} isn't a JSON object", path.display()))?.entry("mcpServers").or_insert_with(|| json!({}));
    let servers = servers.as_object_mut().ok_or_else(|| format!("{}: mcpServers isn't an object", path.display()))?;
    if servers.contains_key(sv.name) {
        return Ok(false);
    }
    servers.insert(sv.name.into(), json!({"command": sv.cmd, "args": sv.args}));
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    let tmp = path.with_extension("raea-tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(&doc).unwrap_or_default() + "\n").map_err(|e| format!("{}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(true)
}

/// Adds a `[mcp_servers.NAME]` table to Codex's config.toml unless one is there; true when it added.
pub fn add_toml(path: &Path, sv: &Server) -> R<bool> {
    let text = std::fs::read_to_string(path).unwrap_or_default();
    let (name, cmd) = (sv.name, sv.cmd);
    if text.lines().any(|l| l.trim() == format!("[mcp_servers.{name}]")) {
        return Ok(false);
    }
    let args = sv.args.iter().map(|a| format!("{a:?}")).collect::<Vec<_>>().join(", ");
    let sep = if text.is_empty() || text.ends_with("\n\n") { "" } else if text.ends_with('\n') { "\n" } else { "\n\n" };
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    std::fs::write(path, format!("{text}{sep}[mcp_servers.{name}]\ncommand = {cmd:?}\nargs = [{args}]\n")).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(true)
}

/// Registers every server raea offers for an agent, a line each saying what happened.
pub fn offer(agent: &str) -> R<String> {
    servers().iter().map(|sv| offer_one(agent, sv)).collect::<R<Vec<_>>>().map(|l| l.join("\n"))
}

/// Registers one MCP server for an agent; the line says what happened. Claude Code rewrites ~/.claude.json while it
/// runs, so its own `claude mcp add` is used when `claude` is on PATH.
fn offer_one(agent: &str, sv: &Server) -> R<String> {
    let name = sv.name;
    let line = |added: bool, at: &Path| if added { format!("{}: MCP server {name} added", at.display()) } else { format!("{}: MCP server {name} already there", at.display()) };
    if agent == "codex" {
        let p = user_home()?.join(".codex/config.toml");
        return Ok(line(add_toml(&p, sv)?, &p));
    }
    let p = json_file(agent)?.ok_or_else(|| format!("no agent {agent:?}"))?;
    if agent == "claude" {
        let listed = Command::new("claude").args(["mcp", "get", name]).output();
        match listed {
            Ok(o) if o.status.success() => return Ok(line(false, &p)),
            Ok(_) => {
                let o = Command::new("claude").args(["mcp", "add", "--scope", "user", name, "--", sv.cmd]).args(&sv.args).output().map_err(|e| e.to_string())?;
                if !o.status.success() {
                    return Err(format!("claude mcp add {name}: {}", String::from_utf8_lossy(&o.stderr).trim()));
                }
                return Ok(line(true, &p));
            }
            Err(_) => {} // no claude on PATH: write its file
        }
    }
    Ok(line(add_json(&p, sv)?, &p))
}

/// A move's guide as a skill of its own, named for the move: its description from the guide's first paragraph.
pub fn pin(to: &Path, mv: &str, v: &str) -> R<String> {
    let guide = raea_io_home::home().join("skills/raea/craft/verbs").join(format!("{mv}.md"));
    let no = format!("no move {mv:?}: `raea guide` lists them");
    if mv.is_empty() || !mv.chars().all(|c| c.is_ascii_lowercase()) {
        return Err(no);
    }
    let text = std::fs::read_to_string(&guide).map_err(|_| no)?;
    let first = text.split("\n\n").nth(1).unwrap_or_default().replace('\n', " ");
    let md = format!("---\nname: {mv}\ndescription: raea's {mv} move, for a note on a raea piece. {}\nversion: {v}\n---\n\n# {mv}\n\nRun `raea guide {mv}` and follow it on the part or moment the note names. Answer the person in their words, never with the move's name. The raea skill has the rest.\n", first.replace(':', " -"));
    let dir = to.join(mv);
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    std::fs::write(dir.join("SKILL.md"), md).map_err(|e| e.to_string())?;
    Ok(format!("{}: /{mv} pinned\n", dir.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_once_and_keeps_what_was_there() {
        let d = std::env::temp_dir().join(format!("raea-agent-mcp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let j = d.join("kimi/mcp.json");
        let all = servers();
        let (blender, forma) = (&all[0], &all[1]);
        assert!(add_json(&j, blender).unwrap());
        assert!(!add_json(&j, blender).unwrap());
        std::fs::write(&j, r#"{"theme":"dark","mcpServers":{"blender":{"command":"mine"}}}"#).unwrap();
        assert!(!add_json(&j, blender).unwrap());
        assert!(add_json(&j, forma).unwrap());
        let kept: Value = serde_json::from_str(&std::fs::read_to_string(&j).unwrap()).unwrap();
        assert_eq!(kept["mcpServers"]["blender"]["command"], "mine");
        assert_eq!(kept["theme"], "dark");
        let pinned = format!("forma-3d@{}", raea_app_forma::VERSION);
        assert!(kept["mcpServers"]["forma"]["args"].as_array().unwrap().iter().any(|a| a == pinned.as_str()), "{kept}");
        let t = d.join("codex/config.toml");
        std::fs::create_dir_all(t.parent().unwrap()).unwrap();
        std::fs::write(&t, "model = \"x\"\n").unwrap();
        assert!(add_toml(&t, blender).unwrap());
        assert!(!add_toml(&t, blender).unwrap());
        assert_eq!(std::fs::read_to_string(&t).unwrap(), "model = \"x\"\n\n[mcp_servers.blender]\ncommand = \"uvx\"\nargs = [\"mcp-for-blender\"]\n");
        assert!(add_toml(&t, forma).unwrap());
        assert!(std::fs::read_to_string(&t).unwrap().contains(&format!("[mcp_servers.forma]\ncommand = {:?}\n", forma.cmd)));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn a_pinned_move_is_a_skill_of_its_own() {
        let d = std::env::temp_dir().join(format!("raea-pin-{}", std::process::id()));
        assert!(pin(&d, "quieter", "9.9").unwrap().contains("/quieter pinned"));
        let md = std::fs::read_to_string(d.join("quieter/SKILL.md")).unwrap();
        assert!(md.starts_with("---\nname: quieter\ndescription: raea's quieter move") && md.contains("\nversion: 9.9\n---\n") && md.contains("raea guide quieter"), "{md}");
        assert!(pin(&d, "../x", "1").is_err() && pin(&d, "nomove", "1").is_err());
        let _ = std::fs::remove_dir_all(&d);
    }
}
