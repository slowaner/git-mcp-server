# Repository filesystem authority

`GIT_BASE_DIR` is the operator ceiling for Git repository data. Every configured
root must already exist as a real directory. Paths are canonicalized and checked
by components; a sibling with the same text prefix is outside the grant. Both
lexical and canonical spellings of approved operating-system aliases work.
User-controlled root aliases and links below a root are rejected, including
dangling links and new destinations through linked parents. Malformed Unicode
paths are rejected before path normalization or native filesystem calls.

Relative paths keep the first configured root as their anchor. Narrowing a
request to the second root does not change this anchor: a relative path into the
first root is denied. Server-issued `repositoryRoots` restrictions intersect the
operator ceiling on every primary and secondary path. An empty restriction
denies access; absence retains the inherited restriction. No tool input exposes
this authority. Without `GIT_BASE_DIR`, explicit trusted native operation retains
the legacy unrestricted operator filesystem ceiling; configure roots to limit it.

## Execution and discovery

On macOS and Linux, native Git runs with the operator's OS permissions and
requires trusted repositories and writers. The process supervisor provides no
filesystem sandbox. Git reopens config files by name. Preventing an untrusted
writer from redirecting an open after validation requires external OS isolation
that enforces the request's roots, or an immutable configuration and directory
hierarchy for the duration of the operation.

Discovery stops at granted roots. Normal, bare and linked repositories are
supported when all backing paths stay in the grant, including Git/common dirs,
worktrees, index and object alternates. Metadata symlinks, linked index files,
HTTP object alternates and ambiguous local
path/config grammar are rejected before native Git can consult them. Discovery
uses at most 100,000 metadata entries and 1 MiB per metadata/config file. Ordinary
metadata is strict UTF-8; literal BOM and U+FFFD bytes in authority values are
preserved. One initial Git config syntax BOM is supported. Pointer records permit
one line ending without Unicode whitespace normalization.

Local `[include]` sections accept a literal `path = filename`. Discovery checks
each target against the request's roots and reads it as single-link regular
UTF-8 metadata. Relative paths start in the containing config's directory at
every level. This also applies to dormant linked-worktree configs found while
scanning the shared Git directory. Missing includes fail discovery.

Each discovery permits eight nested include edges and 4 MiB of config bytes in
total, with a 1 MiB cap per file. `GIT_MAX_CONFIG_VISITS` limits config file
visits per discovery (default 256; integer from 1 to 9007199254740991).
Each existing root config costs one visit. An absent optional root costs none. The
selected root configs are reused during inventory. Repeated includes count on
each visit and take effect at their position in the file. A device/inode pair
already on the active chain is a cycle. Local conditional includes, quoting,
escapes, interpolation, continued lines and inline comments on include paths
are unsupported. Leading `../` components are allowed within the grant.
Backtracking after a named component is rejected to avoid silently skipping a
link or missing directory during normalization.

The gate checks local config file identities and versions between native reads
and before authorizing the operation. A change invalidates the check. These
observations cannot pin the path during Git's subsequent open.

After this local gate, fixed read-only native config introspection uses the same
controlled executor, environment, includes, request byte budget, deadline and
cancellation as the operation. Trusted operator HOME/system configuration,
conditional includes and signing remain supported. Effective worktree paths and
all fetch/push URLs are authorized before the operation. Native top-level,
Git-dir and common-dir results must agree with canonical discovery. The internal
reader is not a public bypass option. Implicit environment loading remains
disabled as described in [Git execution](security/git-execution.md).

## Destinations, remotes and session state

Init runs from an existing authorized ancestor and creates its destination only
after effective config checks. Clone destinations, local source repositories and
worktree add/move/remove paths use the same capability. Recursive submodule clone
is unsupported because its additional sources cannot be preauthorized here.
Fetch, pull and push explicitly disable native submodule recursion, overriding
repository and operator recursion settings until every participating submodule's
metadata, effective configuration and endpoints can be authorized. Ordinary
superproject transfers remain supported; this is not an egress sandbox.
Worktree operands are separated from options. Repository file operands and
untracked no-index diff inputs cannot redirect through outside links; `/dev/null`
is permitted only as the fixed empty left side of that internal diff.
The fixed untracked-file body, stat and combined `--no-index` comparisons omit
native Git-directory/common-directory and top-level queries because they compare
filesystem files. Every call still checks canonical roots, complete
repository metadata, current effective config and all URLs, plus one existing
regular file operand. Ordinary repository commands retain both native namespace
queries. Other no-index argument layouts are unsupported; there is no cached
authority or public bypass mode.
Full untracked diffs use one bounded machine-stat prefix and an unchanged patch
per file. Only the qualified two-path NUL-framed record for the exact literal
operand is supported; malformed output fails the whole request. Prefix bytes
count toward the existing output budgets. Untracked-file enumeration remains
unchanged; this framing does not by itself add newline filename support.
The existing readonly diff auto-exclusions permit only removal-only plain ASCII
basenames, without path separators, glob syntax or additional native magic.
An outer `:(literal)` filename wrapper is decoded exactly once for authority
checking; a filename that itself starts with those bytes remains literal.

Every stored superproject remote URL is checked, including dormant/multiple
URLs, explicit push URLs and longest-prefix `insteadOf`/`pushInsteadOf` rewrites.
Local file URLs are decoded as filesystem paths; ordinary paths are never
URL-decoded. Local transfer sources must have authorized backing metadata before
object/ref transfer. Configuring a missing local endpoint inside the grant is
allowed; transfer requires an existing authorized repository. Home-relative
paths, ambiguous local encodings and custom remote-helper transports fail closed.
Legacy named endpoints in Git/common-directory `remotes/` and `branches/`
files are unsupported and rejected before native Git, including linked-worktree
common metadata. Empty legacy scaffolding remains supported. Migrate these
endpoints explicitly to authorized `remote.<name>.url` configuration; the server
does not parse, migrate or delete legacy files automatically.
An unsafe dormant remote can block other operations; repair its configuration
through the trusted operator before retrying. Operator-native hooks, signing,
global includes, helpers and network access remain trusted execution authority,
not an egress sandbox.

Persisted cwd is revalidated on every consumer, including status, working-directory
resources, setup snapshots and wrapup. Restarting with narrower roots does not
reuse the old grant. Snapshot authorization failures are errors rather than
best-effort warnings, and request poisoning prevents caught optional Git calls
from hiding a forbidden path or returning partial success.

See [private filesystem storage](security-filesystem-storage.md) for ownership,
modes, strict text handling and the explicit v2 namespace migration policy.
