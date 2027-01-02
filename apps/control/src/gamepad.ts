import type {
	GamepadClientMessage,
	WorkspaceId,
} from "@frc-coderunner/contracts";
import { type HalSimBridge, HalSimBridgeUnavailableError } from "./halsim";
import { getLogger } from "./logging";

const log = getLogger("gamepad");

export type GamepadStatus = {
	status: "unknown" | "connected" | "disconnected";
	port: GamepadPort | null;
	label: string | null;
	lastInputAt: string | null;
};

/** 0 is usually the driver, 1 the operator. */
export type GamepadPort = 0 | 1;

export type GamepadLease = { halsimUrl: string } | { halsimPort: number };

export type GamepadLeaseResolver = (
	workspaceId: WorkspaceId,
) => GamepadLease | null;

export type GamepadMessageOutcome = "ok" | "no-lease" | "halsim-unavailable";

type SessionState = {
	workspaceId: WorkspaceId;
	selected: { id: string; label: string; port: GamepadPort } | null;
	lastSeq: number;
	lastInputAt: string | null;
};

export class GamepadSessions {
	private readonly sessions = new Map<WorkspaceId, SessionState>();

	constructor(private readonly halsim: HalSimBridge) {}

	getStatus(workspaceId: WorkspaceId): GamepadStatus {
		const session = this.sessions.get(workspaceId);
		if (!session?.selected) {
			return {
				status: session ? "disconnected" : "unknown",
				port: null,
				label: null,
				lastInputAt: session?.lastInputAt ?? null,
			};
		}
		return {
			status: "connected",
			port: session.selected.port,
			label: session.selected.label,
			lastInputAt: session.lastInputAt,
		};
	}

	handleMessage(
		workspaceId: WorkspaceId,
		message: GamepadClientMessage,
		resolveLease: GamepadLeaseResolver,
	): GamepadMessageOutcome {
		const session = this.ensureSession(workspaceId);

		if (message.type === "select") {
			log.info("gamepad select", {
				workspaceId,
				id: message.id,
				label: message.label,
			});
			const left = session.selected?.port;
			const port = message.port ?? 0;
			session.selected = {
				id: message.id,
				label: message.label,
				port,
			};
			session.lastSeq = -1;
			// Let go of whatever was held on the other slot.
			return left !== undefined && left !== port
				? this.safetyRelease(workspaceId, left, resolveLease)
				: "ok";
		}

		if (message.type === "release") {
			log.info("gamepad release", { workspaceId });
			const port = session.selected?.port;
			session.selected = null;
			session.lastSeq = -1;
			session.lastInputAt = null;
			if (port === undefined) return "ok";
			return this.safetyRelease(workspaceId, port, resolveLease);
		}

		if (!session.selected) {
			// State frame without a prior select; drop.
			return "ok";
		}
		if (message.seq <= session.lastSeq) {
			// Out of order or duplicate. Browsers can re-fire on reconnect.
			return "ok";
		}
		session.lastSeq = message.seq;

		const lease = resolveLease(workspaceId);
		if (!lease) {
			// Silently drop state frames when the sim isn't running (e.g. during a
			// restart).  The controller selection is preserved so frames will flow
			// again once the sim is back up and a lease is available.
			return "ok";
		}
		try {
			this.halsim.applyJoystickState(
				workspaceId,
				halsimTarget(lease),
				session.selected.port,
				message.state,
			);
			session.lastInputAt = new Date().toISOString();
			return "ok";
		} catch (error) {
			if (error instanceof HalSimBridgeUnavailableError) {
				// Silently drop — the bridge is transiently unavailable (e.g. during
				// a restart).  The polled simulationStatus.halsim.connected flag
				// already surfaces this in the UI with a gentler "Waiting for HALSim"
				// warning, so spamming halsim-disconnected at 50 Hz would only cause
				// a sticky error state on the client.
				return "ok";
			}
			throw error;
		}
	}

	// Called when the WS closes or the user explicitly releases. Performs the
	// safety disable and drops the session.
	closeSession(
		workspaceId: WorkspaceId,
		resolveLease: GamepadLeaseResolver,
	): GamepadMessageOutcome {
		const session = this.sessions.get(workspaceId);
		if (!session) return "ok";
		const port = session.selected?.port;
		this.sessions.delete(workspaceId);
		if (port === undefined) return "ok";
		return this.safetyRelease(workspaceId, port, resolveLease);
	}

	reset(workspaceId: WorkspaceId): void {
		const session = this.sessions.get(workspaceId);
		if (session) {
			// Preserve the user's controller selection across sim restarts so the
			// frontend doesn't need to re-select.  Only runtime counters are reset.
			session.lastSeq = -1;
			session.lastInputAt = null;
		}
	}

	private ensureSession(workspaceId: WorkspaceId): SessionState {
		let session = this.sessions.get(workspaceId);
		if (!session) {
			session = {
				workspaceId,
				selected: null,
				lastSeq: -1,
				lastInputAt: null,
			};
			this.sessions.set(workspaceId, session);
		}
		return session;
	}

	private safetyRelease(
		workspaceId: WorkspaceId,
		port: GamepadPort,
		resolveLease: GamepadLeaseResolver,
	): GamepadMessageOutcome {
		const lease = resolveLease(workspaceId);
		if (!lease) return "no-lease";
		try {
			this.halsim.releaseJoystick(workspaceId, halsimTarget(lease), port);
			return "ok";
		} catch (error) {
			if (error instanceof HalSimBridgeUnavailableError) {
				return "halsim-unavailable";
			}
			throw error;
		}
	}
}

function halsimTarget(lease: GamepadLease): string | number {
	return "halsimUrl" in lease ? lease.halsimUrl : lease.halsimPort;
}
