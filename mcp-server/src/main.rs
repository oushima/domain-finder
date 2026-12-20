use std::path::PathBuf;
use std::process::ExitCode;

use solaris_mcp::mcp::SolarisServer;

#[tokio::main]
async fn main() -> ExitCode {
    let mut dicts_dir: Option<PathBuf> = None;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--dicts-dir" => {
                if let Some(val) = args.next() {
                    dicts_dir = Some(PathBuf::from(val));
                }
            }
            "--version" | "-V" => {
                println!(
                    "{} {}",
                    solaris_mcp::mcp::SERVER_NAME,
                    solaris_mcp::mcp::SERVER_VERSION
                );
                return ExitCode::SUCCESS;
            }
            "--help" | "-h" => {
                eprintln!(
                    "Solaris MCP Server (stdio JSON-RPC 2.0)\n\nUsage:\n  solaris-mcp [--dicts-dir <path>]\n\nEnvironment:\n  SOLARIS_DICTS_DIR   Optional path to Solaris public/dicts directory"
                );
                return ExitCode::SUCCESS;
            }
            _ => {}
        }
    }

    let server = match SolarisServer::new(dicts_dir) {
        Ok(s) => s,
        Err(err) => {
            eprintln!("solaris-mcp failed to initialize: {err}");
            return ExitCode::FAILURE;
        }
    };

    if let Err(err) = server.run_stdio().await {
        eprintln!("solaris-mcp runtime error: {err}");
        return ExitCode::FAILURE;
    }

    ExitCode::SUCCESS
}
