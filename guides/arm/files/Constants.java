package frc.robot.subsystems.{{package}};

/**
 * Every number that describes the {{title}}.
 *
 * <p>Angles are in degrees. 0 is the arm pointing straight out, 90 is straight up, and angles below
 * straight out are negative.
 */
public final class {{Class}}Constants {
  private {{Class}}Constants() {}

  /**
   * Is the {{title}} on the robot and plugged in? Change this to false to run the robot without it.
   */
  public static final boolean kInstalled = true;

  // GUIDE: motor-id
  /** CAN ID of the motor controller that turns the arm. */
  public static final int kMotorCanId = 0;

//? motors=two
  // GUIDE: second-motor-id
  /** CAN ID of the second motor controller. */
  public static final int kSecondMotorCanId = 0;

  // GUIDE: second-motor-direction
  /** Does the second motor have to spin the opposite way from the first? */
  public static final boolean kSecondMotorOpposed = true; // not set

//? end
  // GUIDE: gear-ratio
  /** How many times the motor turns for one full turn of the arm. */
  public static final double kGearRatio = 0.0;

  // GUIDE: arm-length
  /** From the pivot to the far end of the arm, in inches. */
  public static final double kArmLengthInches = 0.0;

  // GUIDE: arm-weight
  /** Weight of everything that swings, in pounds. */
  public static final double kArmWeightPounds = 0.0;

  // GUIDE: min-angle
  /** The lowest angle the arm may go to. */
  public static final double kMinAngleDeg = 0.0; // not set

  // GUIDE: max-angle
  /** The highest angle the arm may go to. */
  public static final double kMaxAngleDeg = 0.0; // not set

//? encoder=none
  // GUIDE: start-angle
  /** The angle the arm rests at when the robot is switched on. */
  public static final double kStartAngleDeg = 0.0; // not set

//? end
//? encoder=absolute
  // GUIDE: encoder-offset
  /** What the arm's encoder reads, in degrees, when the arm points straight out. */
  public static final double kEncoderOffsetDeg = 0.0;

  /** Change to true if the encoder's angle goes down when the arm goes up. */
  public static final boolean kEncoderInverted = false;

//? end
  // GUIDE: positions
  /** Where the arm goes to be safe while driving. */
  public static final double kStowAngleDeg = 0.0; // not set

  // GUIDE: current-limit
  /** The most electric current the motor may use, in amps. */
  public static final int kCurrentLimitAmps = {{currentLimit}};

  // GUIDE: speed
  /** The fastest the arm may turn, in degrees per second. */
  public static final double kMaxSpeedDegPerSec = 90.0;

  /** How quickly the arm may speed up and slow down, in degrees per second, every second. */
  public static final double kMaxAccelDegPerSecSq = 180.0;

  // GUIDE: gains
  /** Gravity: the volts that hold the arm still when it points straight out. */
  public static final double kG = 0.0;

  /** Velocity: the volts for each degree per second of speed. */
  public static final double kV = 0.0;

  /** Proportional: the volts for each degree the arm is away from where it should be. */
  public static final double kP = 0.0;

  /** Derivative: the volts for each degree per second of wrong speed. Calms shaking. */
  public static final double kD = 0.0;
}
