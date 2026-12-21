use std::ffi::OsString;
use std::process::Command;

const ENGINE: &str = if cfg!(windows) { "formsurface-engine.exe" } else { "formsurface-engine" };

pub fn command_line() -> Option<i32> {
    let mut args = std::env::args_os().skip(1);
    let first = args.next()?;
    let mut rest: Vec<OsString> = args.collect();
    match first.to_str()? {
        "mcp" | "--mcp" => Some(hand_over(rest)),
        "run" if rest.first().is_some_and(|word| word == "mcp") => {
            rest.remove(0);
            Some(hand_over(rest))
        }
        "--version" | "version" => {
            println!("formsurface {}", env!("CARGO_PKG_VERSION"));
            Some(0)
        }
        _ => None,
    }
}

fn engine() -> Option<std::path::PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [dir.join(ENGINE), dir.join("../Resources").join(ENGINE)].into_iter().find(|p| p.is_file())
}

fn hand_over(rest: Vec<OsString>) -> i32 {
    let Some(program) = engine() else {
        eprintln!("formsurface: the engine ({ENGINE}) is not beside this program, so FormSurface cannot answer over MCP. Reinstall FormSurface.");
        return 1;
    };
    let mut command = Command::new(program);
    command.args(["run", "mcp"]).args(rest);
    run(command)
}

#[cfg(unix)]
fn run(mut command: Command) -> i32 {
    use std::os::unix::process::CommandExt;
    let err = command.exec();
    eprintln!("formsurface: the engine could not start: {err}");
    1
}

#[cfg(not(unix))]
fn run(mut command: Command) -> i32 {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    match command.status() {
        Ok(status) => status.code().unwrap_or(1),
        Err(err) => {
            eprintln!("formsurface: the engine could not start: {err}");
            1
        }
    }
}
