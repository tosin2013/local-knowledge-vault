# AI providers (local-first registry)

Vault answers from **your notes only**, with citations. The model that writes the answer is
pluggable. Local models come first. Cloud models are used only when you enable them.

## How Vault picks a model

The **Use** setting (Advanced → AI providers, or click the AI chip in the header):

- **Auto (local first):** the default for new installs. Vault tries, in order:
  1. **Ollama** at `http://127.0.0.1:11434` (or `LKV_OLLAMA_URL`). The model is auto-picked from
     what's installed. Embedding models are skipped, models of 3B+ params are preferred, and
     qwen3 → llama3.2 → llama3 → gemma3 → mistral are preferred in that order.
     `LKV_OLLAMA_MODEL` forces one model.
  2. **LM Studio** at `http://127.0.0.1:1234/v1` (or `LKV_LMSTUDIO_URL`), using whichever model
     it has loaded.
  3. Any other **local** provider you added (a localhost/LAN OpenAI-compatible server).
  4. **Enabled cloud providers** that have a key, in list order. A disabled cloud provider is never called.

  If one candidate fails mid-request, Vault falls through to the next. When that ends at a cloud
  provider, the answer carries a **Cloud fallback** badge in Ask and Media chat, so you can see that
  your question and the matching note passages left this computer.
- **Auto — local only (never cloud):** steps 1–3 only. Cloud providers are never called, even when
  they are enabled. If no local model is running, Ask says so and shows search results only.
- **A specific provider ("Groq only", …):** uses only that provider, with no fallback. That keeps
  an explicit cloud choice predictable, and it's what a migrated Groq setup uses (see below).
  Answers from a cloud provider you picked carry a plain **Cloud** badge.

If nothing local is running and no cloud provider is enabled, Ask shows the **first-run card**:

- It suggests starting Ollama or LM Studio and recommends **`ollama pull qwen3:8b`**. Qwen3 8B is
  about 5 GB and currently the best 7–8B instruction follower for "answer only from these
  passages and cite them". `llama3.1:8b` is a good alternative.
- It has **Re-check** and a visible **Use a cloud model instead** button.
- Search always works, even with no model at all.

If the model in use looks tiny (<3B params, judged from the name or Ollama's `parameter_size`),
Vault shows a gentle hint that bigger models follow the citation rules more reliably.

## Built-in presets

| Preset | Base URL | Default model | Key |
|---|---|---|---|
| Ollama (local) | `http://127.0.0.1:11434` | auto-pick installed | none |
| Ollama Cloud | `https://ollama.com/v1` | you choose (Fetch models) | required |
| LM Studio (local) | `http://127.0.0.1:1234/v1` | loaded model | none |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | required |
| Anthropic | `https://api.anthropic.com/v1` | `claude-haiku-4-5` | required |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.8-flash` | required |
| OpenRouter | `https://openrouter.ai/api/v1` | `openrouter/auto` (`openrouter/free` for free models) | required |
| Mistral | `https://api.mistral.ai/v1` | `mistral-small-latest` | required |
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash` | required |
| Together | `https://api.together.ai/v1` | `meta-llama/Llama-3.3-70B-Instruct-Turbo` | required |
| Groq | `https://api.groq.com/openai/v1` | `openai/gpt-oss-20b` | required |
| xAI | `https://api.x.ai/v1` | `grok-4.3` | required |
| Custom | any OpenAI-compatible URL (vLLM, llama.cpp server, LocalAI, Jan, gateways) | you choose | optional |

Transports:

- `openai-compatible` (`/chat/completions`, `/models`) covers most providers.
- `anthropic` is the Messages API: `x-api-key` + `anthropic-version: 2023-06-01`, top-level
  `system`, and no temperature.
- `ollama` is `/api/generate` and `/api/tags`.
- Gemini goes through Google's official OpenAI-compatible endpoint.

Model defaults change often. Use **Fetch models** in the dialog to pick from the provider's live list.

## Add your own provider

Go to Advanced → AI providers → **Add provider**:

1. Pick a preset, or **Custom (OpenAI-compatible)** and then the API style.
2. Set the name, base URL, API key (masked, and optional for local servers) and model. **Fetch
   models** lists what the server offers.
3. **Test connection** sends `Reply with exactly: OK` and shows the latency or the exact error
   (for example `HTTP 401: Invalid API key`).
4. Click **Save**. The provider appears in the list with an enable switch. Local servers go in the local section.

A Custom provider counts as local only when its address is on this computer or your own network
(`localhost`, `.local`, `192.168.…`, `10.…` and similar). Anything else is treated as cloud.

## Voice: speech servers

Voice study (Settings → AI providers → Voice) has a **Listening provider** (speech to text) and a
**Speaking provider** (spoken replies). Both default to Ollama (`lfm3-audio` and `phonon`). Any
OpenAI-compatible server with `/v1/audio/transcriptions` or `/v1/audio/speech` works too. Pick it
in Settings → Voice, then choose its **Speech-to-text model** or **Speech model**; Vault suggests
one from the server's model list.

### A natural voice without Ollama: Kokoro in Docker or Podman

[Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) (Apache-2.0) runs the Kokoro-82M voice
model behind an OpenAI-compatible speech API, on your own computer. The CPU image works on Apple
Silicon and Intel/AMD (arm64 and amd64) and is about 4.5 GB.

```bash
# Docker
docker run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest

# Podman
podman run -d --name kokoro -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
```

With an NVIDIA GPU on Linux, use `ghcr.io/remsky/kokoro-fastapi-gpu:latest` and add `--gpus all`
(Docker) or `--device nvidia.com/gpu=all` (Podman with the NVIDIA container toolkit). On a Mac use
the CPU image: containers can't use the Apple GPU. For a setup that shouldn't change under you,
use a release tag instead of `latest`.

Check it's up (the first start can take a minute):

```bash
curl http://localhost:8880/v1/models    # lists kokoro, tts-1, …
```

Then in Vault:

1. Settings → AI providers → **Add provider** → **Custom (OpenAI-compatible)**, base URL
   `http://localhost:8880/v1`, no API key. It's saved as a local provider.
2. Settings → Voice → **Speaking provider** → your Kokoro provider. The **Speech model** becomes
   `kokoro`.
3. Pick a voice in the **Voice** list and click **Test voice**. Vault lists Kokoro's voices with
   their accent and gender, for example `af_heart (American English, female)` (Kokoro's default)
   or `bm_george (British English, male)`.

The **Listening provider** stays separate: Ollama, or a Whisper server such as a gateway that
serves `whisper-small` (pick its **Speech-to-text model**). Your recordings go to the listening
provider and Vault's replies to the speaking provider; Settings warns about each one that's in
the cloud.

Stop or remove Kokoro with `docker stop kokoro` / `docker rm kokoro` (or `podman …`).

## Where keys live

- Keys are **write-only** in the UI. The renderer only ever sees `hasKey` / `keySource`.
- Keys you save are stored in `<userData>/lkv-keys/<provider-id>.key`, encrypted with the OS
  keychain via Electron `safeStorage` (macOS Keychain, Windows DPAPI, Linux libsecret/kwallet).
  When OS encryption isn't available (including Linux with no keyring, where Electron would only use
  a fixed password), they fall back to plaintext with `0700` directory and `0600` file permissions,
  and AI providers shows a notice saying so.
- Keys saved as plaintext earlier (before encryption existed, or while no keyring was available) are
  encrypted the next time Vault starts with encryption available. This covers `lkv-keys/*.key`, the
  legacy Groq/xAI files, the Vault Bridge token and MCP sign-in tokens. Each file is checked by
  decrypting it before the original is replaced, and is left as it was if anything fails.
- Env vars win over files: `LKV_<PRESET>_API_KEY` or the provider's usual name (`OPENAI_API_KEY`,
  `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `MISTRAL_API_KEY`,
  `DEEPSEEK_API_KEY`, `TOGETHER_API_KEY`, `GROQ_API_KEY`, `XAI_API_KEY`).
- For compatibility, the Groq and xAI entries keep using the legacy `lkv-groq-key` /
  `lkv-xai-key` files.
- Removing a provider deletes only its own `lkv-keys/` file. Legacy key files are never deleted.

`<userData>` is `~/.config/local-knowledge-vault` on Linux,
`~/Library/Application Support/local-knowledge-vault` on macOS and
`%APPDATA%\local-knowledge-vault` on Windows. `LKV_USER_DATA_DIR` overrides it (useful for a
throwaway profile).

## Migration from the old Groq / Grok settings

On first launch after the update, Vault builds `<userData>/lkv-providers.json` from
`lkv-llm.json`:

| Old setting | New selection |
|---|---|
| `provider: "groq"` | Groq only |
| `provider: "grok"` | xAI only |
| `provider: "ollama"` | Ollama only |
| `provider: "auto"` + Groq enabled | Groq only (old Auto tried Groq first) |
| `provider: "auto"` + only Grok enabled | xAI only |
| otherwise | Auto (local first) |

Groq and xAI entries are created with your old models and enable flags, and keep reading the
same key files. `lkv-llm.json` and the key files are left untouched. To go local-first, switch
**Use** to **Auto**.

A corrupt `lkv-providers.json` is copied aside (`lkv-providers.json.corrupt-<time>`) rather
than silently discarded.

## Privacy

- With a local provider, your notes and questions stay on the computer. (Separately, installed
  builds check GitHub for a newer release on launch; turn that off in **Settings → Updates**.)
- With a cloud provider, the question, the matching note passages, and recent chat turns are
  sent to that provider. Nothing else is sent.
- Health checks ping local servers only. Cloud providers aren't contacted until you ask something.
