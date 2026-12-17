# Prion

Prion is a conversational AI chat app built with React, TypeScript, and Vite. It sends chat requests from a small Node.js server to NVIDIA NIM's OpenAI-compatible chat completions API. The NVIDIA API key stays on the server and is never included in browser code.

## Set up AI chat

Requirements: Node.js 22.12+ and pnpm.

1. Create an NVIDIA API key and choose a model available to your NVIDIA account.
2. Copy `.env.example` to `.env`:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Edit `.env` and set your key and model:

   ```env
   NVIDIA_API_KEY=your_nvidia_api_key
   MODEL=your_nvidia_model_id
   ```

4. Install dependencies and start the app:

   ```sh
   pnpm install
   pnpm dev
   ```

`pnpm dev` starts both the Vite website and the local API server. Open the address printed by Vite. Confirm that the model ID is available to your NVIDIA API key.

## Production

```sh
pnpm build
pnpm start
```

The production server serves the built website and handles AI requests. Configure `NVIDIA_API_KEY` and `MODEL` in the server environment; never put provider keys in frontend code or commit your `.env` file.

Conversation history is kept in browser memory and is sent to NVIDIA NIM to generate replies. It is not saved after a page refresh.

The Node server binds to `127.0.0.1` by default for local use. Before exposing it to a network, add authentication and request rate limits; only then configure `HOST=0.0.0.0`.
