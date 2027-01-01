import { Database } from "bun:sqlite";

export type SaveRecord = {
	repo: string;
	branch: string;
	commit: string;
	savedAt: string;
};

/** The autosave this workspace is building on. */
export type AutosaveRecord = {
	repo: string;
	/** Branch the student was on. */
	branch: string;
	/** Commit the snapshot was made on. */
	base: string;
	/** Latest snapshot the server holds. */
	commit: string;
	/** Names this run of snapshots in the server's mirror. */
	chain: string;
	/** Autosave branch on GitHub, once there is one. */
	remoteBranch: string | null;
	/** Latest snapshot on GitHub; behind `commit` after a failed push. */
	pushed: string | null;
	pushedAt: string | null;
};

/**
 * Team features keep their own database file. A CodeRunner migration would stop
 * older versions from starting ("Applied migration … is missing from disk"),
 * which would break rolling the server back.
 */
export class TeamStore {
	private readonly db: Database;

	constructor(path: string) {
		this.db = new Database(path, { create: true });
		this.db.exec(`CREATE TABLE IF NOT EXISTS saves (
			workspace_id TEXT PRIMARY KEY,
			repo TEXT NOT NULL,
			branch TEXT NOT NULL,
			commit_sha TEXT NOT NULL,
			saved_at TEXT NOT NULL
		)`);
		this.db.exec(`CREATE TABLE IF NOT EXISTS autosaves (
			workspace_id TEXT PRIMARY KEY,
			record_json TEXT NOT NULL
		)`);
	}

	lastSave(workspaceId: string): SaveRecord | null {
		return this.db
			.query<SaveRecord, [string]>(
				'SELECT repo, branch, commit_sha AS "commit", saved_at AS savedAt FROM saves WHERE workspace_id = ?',
			)
			.get(workspaceId);
	}

	recordSave(workspaceId: string, save: SaveRecord): void {
		this.db
			.query(
				`INSERT INTO saves (workspace_id, repo, branch, commit_sha, saved_at) VALUES (?, ?, ?, ?, ?)
				ON CONFLICT(workspace_id) DO UPDATE SET repo = excluded.repo, branch = excluded.branch,
				commit_sha = excluded.commit_sha, saved_at = excluded.saved_at`,
			)
			.run(workspaceId, save.repo, save.branch, save.commit, save.savedAt);
	}

	autosave(workspaceId: string): AutosaveRecord | null {
		const row = this.db
			.query<{ record_json: string }, [string]>(
				"SELECT record_json FROM autosaves WHERE workspace_id = ?",
			)
			.get(workspaceId);
		return row ? (JSON.parse(row.record_json) as AutosaveRecord) : null;
	}

	recordAutosave(workspaceId: string, record: AutosaveRecord): void {
		this.db
			.query(
				"INSERT OR REPLACE INTO autosaves (workspace_id, record_json) VALUES (?, ?)",
			)
			.run(workspaceId, JSON.stringify(record));
	}

	clearAutosave(workspaceId: string): void {
		this.db
			.query("DELETE FROM autosaves WHERE workspace_id = ?")
			.run(workspaceId);
	}

	close(): void {
		this.db.close();
	}
}
