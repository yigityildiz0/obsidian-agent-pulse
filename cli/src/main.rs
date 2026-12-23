/// println! that exits quietly when stdout is closed (e.g. `agent-pulse demo | head`).
macro_rules! say {
    ($($t:tt)*) => {{
        use std::io::Write as _;
        if writeln!(std::io::stdout(), $($t)*).is_err() {
            std::process::exit(0);
        }
    }};
}

mod cmds;
mod log;
mod payload;
#[cfg(test)]
mod tests;
mod vault;

const HELP: &str =
    "agent-pulse - log which vault notes your AI agents touch (for the Agent Pulse Obsidian plugin)

USAGE
  agent-pulse hook --agent <name> [--vault <path>]...   read a harness hook payload on stdin
  agent-pulse emit --agent <a> --op <op> --path <p> [--vault V] [--session s] [--sub s] [--from p]
  agent-pulse register <vault>      add a vault to ~/.agent-pulse/vaults.json and opt it in
  agent-pulse unregister <vault>    remove a vault from the registry
  agent-pulse vaults                list registered vaults
  agent-pulse snippet <harness>     print a hook config: claude codex gemini antigravity qwen kimi
                                    cursor copilot crush droid opencode
  agent-pulse doctor                check vaults, opt-in folders, recent events
  agent-pulse stats [--vault V] [--json]   show log storage usage
  agent-pulse prune [--vault V] [--hours H] [--max-bytes B] [--json]   prune old/excess events
  agent-pulse demo --vault V [--seconds 30]   write simulated agent activity
  agent-pulse --version | --help

Only vaults with a <vault>/.agent-pulse/ folder are written to. Hook mode always exits 0
and prints nothing on stdout; set AGENT_PULSE_DEBUG=1 to see why an event was skipped.";

pub struct Args {
    pub pos: Vec<String>,
    pub flags: Vec<(String, String)>,
}

impl Args {
    pub fn parse(argv: &[String]) -> Result<Args, String> {
        const VALUED: &[&str] = &[
            "agent",
            "vault",
            "op",
            "path",
            "session",
            "sub",
            "from",
            "seconds",
            "tool",
            "hours",
            "max-bytes",
        ];
        const FLAGS: &[&str] = &["json"];
        let mut a = Args {
            pos: Vec::new(),
            flags: Vec::new(),
        };
        let mut it = argv.iter();
        while let Some(t) = it.next() {
            if let Some(name) = t.strip_prefix("--") {
                let (k, v) = match name.split_once('=') {
                    Some((k, v)) => (k.to_string(), v.to_string()),
                    None if FLAGS.contains(&name) => (name.to_string(), "1".to_string()),
                    None if VALUED.contains(&name) => (
                        name.to_string(),
                        it.next().ok_or(format!("--{name} needs a value"))?.clone(),
                    ),
                    None => return Err(format!("unknown flag --{name}")),
                };
                if !VALUED.contains(&k.as_str()) && !FLAGS.contains(&k.as_str()) {
                    return Err(format!("unknown flag --{k}"));
                }
                a.flags.push((k, v));
            } else {
                a.pos.push(t.clone());
            }
        }
        Ok(a)
    }
    pub fn get(&self, k: &str) -> Option<&str> {
        self.flags
            .iter()
            .rev()
            .find(|(n, _)| n == k)
            .map(|(_, v)| v.as_str())
    }
    pub fn all(&self, k: &str) -> Vec<String> {
        self.flags
            .iter()
            .filter(|(n, _)| n == k)
            .map(|(_, v)| v.clone())
            .collect()
    }
}

fn main() {
    let argv: Vec<String> = std::env::args_os()
        .skip(1)
        .map(|a| a.to_string_lossy().into_owned())
        .collect();
    let first = argv.first().map(String::as_str).unwrap_or("");
    if first == "hook" {
        cmds::hook(&argv[1..]);
        return; // always exit 0
    }
    let result = match first {
        "" | "-h" | "--help" | "help" => {
            say!("{HELP}");
            Ok(())
        }
        "-V" | "--version" | "version" => {
            say!("agent-pulse {}", env!("CARGO_PKG_VERSION"));
            Ok(())
        }
        cmd => Args::parse(&argv[1..]).and_then(|a| cmds::run(cmd, &a)),
    };
    if let Err(e) = result {
        eprintln!("agent-pulse: {e}");
        std::process::exit(1);
    }
}
