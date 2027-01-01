/** A guide problem worth showing to the student, with its HTTP status. */
export class GuideError extends Error {
	constructor(
		message: string,
		readonly status = 409,
	) {
		super(message);
		this.name = "GuideError";
	}
}
