/** A save problem worth showing to the student, with the HTTP status to use. */
export class TeamSaveError extends Error {
	constructor(
		message: string,
		readonly status = 409,
	) {
		super(message);
		this.name = "TeamSaveError";
	}
}
