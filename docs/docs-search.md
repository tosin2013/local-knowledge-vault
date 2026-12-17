# Search the docs

When your notes don't have the answer, Vault can search official documentation for you, using an MCP
documentation server you connect. You choose what to keep: a result becomes an ordinary note only
when you click **Save as note**. After that, answers cite it like any other note, so the rule
stays the same: every answer cites a note or says it doesn't know.

This is most useful when studying for hands-on certification exams, where exact commands and the
exam's product version matter.

## Set it up

1. Open **Plugins → MCP connections**.
2. Under **Add a documentation server**, click **Add Context7**, **Add Red Hat Documentation** or
   **Add AWS Knowledge**.
3. On the server's card, turn on **Use for doc search**. Vault connects first. Red Hat opens its
   sign-in page in your browser; Context7 and AWS Knowledge need no sign-in.

Doc search is off for every server until you turn it on. You can add any other documentation
server by URL with **Add MCP server**, then turn on doc search for it the same way.

## Manage servers

Everything is on the server's card in **Plugins → MCP connections**:

- **Add**: the one-click buttons under **Add a documentation server**, or **Add MCP server** with a name
  and a Streamable HTTP URL.
- **Remove**: **Remove** forgets the server and its sign-in. Notes you saved from it stay. A removed
  one-click server gets its **Add** button back.
- **Status**: the chip shows Connected, Disconnected, Needs sign-in or Error, with the error under it.
  **Connect**, **Reconnect** or **Retry Connect** tries again. Added servers are listed under
  **Documentation servers** (the built-in ones) and **Other MCP servers** (ones you added by URL).
- **Check**: asks the server for its tool list and shows OK or the problem, how long it took and
  when it was checked. It never opens a sign-in page and leaves the server connected or disconnected
  as it was. A server that needs you to sign in shows "Needs sign-in"; click **Connect**. Problems are
  in plain words, for example "Can't find docs.example.com. Check the address." or "No MCP server at
  that address". A check gives up after 15 seconds and closes its connection. The last result stays
  on the card until you quit Vault, and a check of a signed-out server saves nothing.
- **Tools**: a connected server lists its tools with the first sentence of each description. Hold
  the pointer over one to read all of it.

## Use it

- In chat, a reply that cites no note shows **Search the docs**. It opens a search with your question
  already filled in.
- Or click **Search docs** at the top of MCP connections.

Fill in:

- **Product**: for example `kubernetes`, `podman` or `istio`. Context7 searches one product at a time,
  so it needs this.
- **Version**: optional. Use the version your exam runs on, for example `v1.33`.
- **What to look up**: one topic, for example "expose a deployment as a service".

Each result shows where it came from and its version. Click **Save as note** on the ones you want.
Then click **Ask again**: your question goes back in the box, and the next answer can cite the
new note. Saved notes go into the project chat is set to, or a project Vault picks if chat is set to All.

A saved note starts with its source URL, the server, what was searched and the version
(or "version unknown"), then the documentation text.

## Servers

| Server | Sign-in | Search by version | Good for |
|---|---|---|---|
| **Context7** (`https://mcp.context7.com/mcp`) | none | **yes** | Open-source projects: Kubernetes, RHEL, Podman, Istio, Cilium, Ansible, Elasticsearch, HashiCorp Vault, Linux man pages, and many more |
| **Red Hat Documentation** (`https://docs-mcp.api.redhat.com/mcp`) | Red Hat account, in your browser | no, but results for your version (from their link, e.g. `…/red_hat_enterprise_linux/9/…`) are labeled and listed first | Red Hat product docs: RHEL, OpenShift, Ansible Automation Platform |
| **AWS Knowledge** (`https://knowledge-mcp.global.api.aws`) | none (rate-limited) | no; put the service in **Product**, for example `EKS` | AWS documentation, What's New posts, blogs and best practices. Subject to the [AWS Site Terms](https://aws.amazon.com/terms/) |

Other documentation servers that work without sign-in, if you want to add one by URL:

| Server | URL | Notes |
|---|---|---|
| GitMCP | `https://gitmcp.io/docs` | Docs kept in GitHub repositories. Returns the docs' own text. Community-run. No version search. |
| DeepWiki | `https://mcp.deepwiki.com/mcp` | GitHub repositories. Answers are AI summaries, which are weaker for citing. No version search. |
| Cloudflare Docs | `https://docs.mcp.cloudflare.com/mcp` | Cloudflare products. No version search. |

A result is only labeled with a version when it shows that version, for example in its link
(`…/snapshot-final-v1.33/…`). Servers sometimes answer with their latest docs instead. When that
happens, or when a server can't search by version at all, Vault says so and marks the results
"version unknown".

## Hands-on exams

These exams are fully or mostly hands-on, can be practised on your own computer, and have docs a
server above covers. Check the version on the exam's official page before you search. Versions
change during the year.

| Exam | Practise with | Docs |
|---|---|---|
| CKA, CKAD, CKS | kind or minikube | Context7 (`kubernetes`) |
| RHCSA, RHCE | RHEL virtual machines | Red Hat Documentation, Context7 (RHEL) |
| EX280, EX380 (OpenShift) | OpenShift Local (EX380 needs about 32 GB of memory) | Red Hat Documentation |
| EX188 (Red Hat containers) | Podman | Context7 (`podman`), Red Hat Documentation |
| EX374 (Ansible Automation Platform) | ansible-core, ansible-navigator, RHEL virtual machines | Context7 (`ansible`), Red Hat Documentation |
| LFCS | any Linux virtual machine | Context7 (Linux man pages) |
| CKNE (Kubernetes network engineer) | kind with Cilium and Istio | Context7 (`kubernetes`, `cilium`, `istio`) |
| ICA (Istio) | kind with Istio | Context7 (`istio`) |
| CNPE (cloud native platform engineer) | kind with Argo, Flux, Crossplane and others (needs a lot of memory) | Context7 |
| Elastic Certified Engineer | Elasticsearch in Docker | Context7 (`elasticsearch`) |
| HashiCorp Vault Operations Advanced | `vault server -dev` | Context7 (`hashicorp vault`) |

Less suited:

- **Cisco CCNA and Juniper:** they need network devices or simulators.
- **CompTIA and Microsoft lab questions:** these are graphical simulations.
- **OSCP:** a live penetration test.
- **Multiple-choice exams** (Terraform Associate, Docker DCA, LPIC-1 and others): use practice tests instead.

Exam rules: only save public documentation. Never save, share or recreate exam questions. Most
vendors' candidate agreements forbid it.

## Privacy

- Your search words go to the server you search. Nothing else from your notes is sent.
- Nothing is sent to a documentation server unless you search it.
- Saving a result uses no model and sends nothing anywhere.
- Doc search only calls a server's read-only tools, never tools that change anything.
