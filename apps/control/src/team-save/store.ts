import { Database } from "bun:sqlite";

export type SaveRecord = {
	repo: string;
	branch: string;
	commit: string;
	savedAt: string;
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

	close(): void {
		this.db.close();
	}
}
