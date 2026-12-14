# Local Ollama setup for the SDMS Assistant

The existing SDMS chat panel sends authenticated requests to Express. The backend talks to Ollama locally and queries Oracle only through its validated, read-only SQL path. No AI credential or Oracle configuration is placed in the renderer.

## Windows 11 setup

1. Install Ollama for Windows from the [official Ollama Windows download page](https://ollama.com/download/windows).
2. Open PowerShell and download the requested model:

   ```powershell
   ollama pull qwen2.5:3b
   ```

3. Start the local model service (the Ollama Windows app may already run it), then verify the model:

   ```powershell
   ollama run qwen2.5:3b
   ```

   Exit the interactive prompt after confirming the model responds. The backend communicates with Ollama at `http://127.0.0.1:11434` by default.

   The selected [qwen2.5:3b model](https://ollama.com/library/qwen2.5:3b) is about 1.9 GB in the Ollama library. The local request uses Ollama's `/api/chat` endpoint with streaming disabled and JSON mode for query proposals.

4. Configure the backend environment if needed:

   ```text
   OLLAMA_BASE_URL=http://127.0.0.1:11434
   OLLAMA_MODEL=qwen2.5:3b
   ```

   These variables are optional; the values above are the defaults. Keep them in the backend environment, never in `VITE_*` frontend variables.

5. Start the SDMS API and desktop app as usual. Sign in with an SDMS account and open the existing floating SDMS Assistant.

## Other computers

Install Ollama and pull `qwen2.5:3b` on every computer that runs the SDMS backend. The model is local to that computer; SDMS does not download it automatically. If Ollama runs on another trusted host, set `OLLAMA_BASE_URL` in the backend environment to that host's Ollama endpoint and apply network controls appropriate for that deployment. Never expose Ollama or Oracle credentials to the browser.

## Resource use

The backend requests a 2,048-token context and up to 500 generated tokens to limit memory use on the 8 GB target computer. The model may respond slowly on CPU-only hardware. Ollama unavailable, timeout, and missing-model conditions are returned as clear chat messages.

## Oracle grounding and access limits

For database questions, the model proposes a query but the backend validates it against live `USER_TAB_COLUMNS` and constraint metadata. Only single-table `SELECT` queries with explicit columns, basic aggregates, simple bound predicates and a 50-row cap are accepted. SQL writes, comments, subqueries, joins, unions, and multi-statement requests are rejected. The backend injects the authenticated shop and cashier binds; client context never supplies the authorization IDs.

Historical basket `STORE_ID` values are not mapped to operational shop IDs, and historical values are not labeled with a currency. The last live schema inspection found only imported history and identity/shop tables; operational customers, memberships, catalogues, discount rules and sales were absent. Database questions for those features will be reported as unavailable until those tables are installed and populated.
