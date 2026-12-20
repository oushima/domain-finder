//! Native Rust MCP server exposing Solaris domain availability scanning,
//! pattern constraints, 78-language similarity search, dictionary definitions,
//! deep RDAP/WHOIS/DNS inspection, and wholesale currency conversion.

pub mod currency;
pub mod definitions;
pub mod dictionaries;
pub mod error;
pub mod handles;
pub mod languages;
pub mod mcp;
pub mod patterns;
pub mod scanner;
pub mod similarity;
pub mod suggest;
pub mod tlds;
