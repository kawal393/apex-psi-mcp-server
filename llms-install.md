# Installing APEX PSI in Cline

APEX PSI is a hosted remote MCP server. No build, clone or local process is required.

Add this to the MCP servers configuration:

{
  "mcpServers": {
    "apex-psi": {
      "type": "streamableHttp",
      "url": "https://qhtntebpcribjiwrdtdd.supabase.co/functions/v1/apex-psi-mcp"
    }
  }
}

No API key is needed. The free tier allows 20 operations a minute and 100 a day.
An API key is optional and only raises the daily limit.

Tools exposed: seal, verify, anchor, cite, verify_chain.

Verify it works: ask Cline to seal a short string, then verify the returned
receipt. Verification needs no account and no connection to the server.
