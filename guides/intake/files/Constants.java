package frc.robot.subsystems.{{package}};

/**
 * Every number that describes the {{title}}.
//? deploy=arm
 *
 * <p>Angles are in degrees. 0 is the intake pointing straight out, 90 is straight up, and angles
 * below straight out are negative.
//? end
 */
public final class {{Class}}Constants {
  private {{Class}}Constants() {}

  /**
   * Is the {{title}} on the robot and plugged in? Change this to false to run the robot without it.
   */
  public static final boolean kInstalled = true;

  // GUIDE: roller-id
  /** CAN ID of the motor controller that spins the rollers. */
  public static final int kRollerCanId = 0;

//? motors=two
  // GUIDE: second-roller-id
  /** CAN ID of the second roller motor controller. */
  public static final int kSecondRollerCanId = 0;

  // GUIDE: second-roller-direction
  /** Does the second motor have to spin the opposite way from the first? */
  public static final boolean kSecondRollerOpposed = true; // not set

//? end
  // GUIDE: beam-port
  /** Which digital input (DIO) port on the robot controller the beam break is plugged into. */
  public static final int kBeamBreakDigitalPort = 0; // not set

  // GUIDE: volts
  /** How hard the rollers pull a game piece in, in volts. 12 is full power. */
  public static final double kIntakeVolts = 0.0;

  // GUIDE: current-limit
  /** The most electric current each roller motor may use, in amps. */
  public static final int kRollerCurrentLimitAmps = {{currentLimit}};
//? deploy=arm

  // GUIDE: arm-id
  /** CAN ID of the motor controller that swings the intake down and up. */
  public static final int kArmCanId = 0;

  // GUIDE: arm-gear-ratio
  /** How many times the arm motor turns for one full turn of the intake. */
  public static final double kArmGearRatio = 0.0;

  // GUIDE: arm-length
  /** From the pivot to the far end of the intake, in inches. */
  public static final double kArmLengthInches = 0.0;

  // GUIDE: arm-weight
  /** Weight of everything that swings, in pounds. */
  public static final double kArmWeightPounds = 0.0;

  // GUIDE: deployed-angle
  /** The angle when the intake is down, ready for game pieces. It never goes lower. */
  public static final double kDeployedAngleDeg = 0.0; // not set

  // GUIDE: stowed-angle
  /** The angle when the intake is folded up. It never goes higher. */
  public static final double kStowedAngleDeg = 0.0; // not set

//? encoder=absolute
  // GUIDE: encoder-offset
  /** What the encoder reads, in degrees, when the intake points straight out. */
  public static final double kEncoderOffsetDeg = 0.0;

  /** Change to true if the encoder's angle goes down when the intake goes up. */
  public static final boolean kEncoderInverted = false;

//? end
  // GUIDE: arm-current-limit
  /** The most electric current the arm motor may use, in amps. */
  public static final int kArmCurrentLimitAmps = {{armCurrentLimit}};

  // GUIDE: speed
  /** The fastest the intake may swing, in degrees per second. */
  public static final double kMaxSpeedDegPerSec = 180.0;

  /** How quickly the intake may speed up and slow down, in degrees per second, every second. */
  public static final double kMaxAccelDegPerSecSq = 360.0;

  // GUIDE: gains
  /** Gravity: the volts that hold the intake still when it points straight out. */
  public static final double kG = 0.0;

  /** Velocity: the volts for each degree per second of speed. */
  public static final double kV = 0.0;

  /** Proportional: the volts for each degree the intake is away from where it should be. */
  public static final double kP = 0.0;

  /** Derivative: the volts for each degree per second of wrong speed. Calms shaking. */
  public static final double kD = 0.0;
//? end
}
