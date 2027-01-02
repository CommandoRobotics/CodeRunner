package frc.robot.subsystems.{{package}};

/**
 * Every number that describes the {{title}}.
 *
 * <p>Heights are in inches. 0 is the carriage at the very bottom.
 */
public final class {{Class}}Constants {
  private {{Class}}Constants() {}

  /**
   * Is the {{title}} on the robot and plugged in? Change this to false to run the robot without it.
   */
  public static final boolean kInstalled = true;

  // GUIDE: motor-id
  /** CAN ID of the motor controller that lifts the elevator. */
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
  /** How many times the motor turns for one full turn of the drum or sprocket. */
  public static final double kGearRatio = 0.0;

  // GUIDE: travel-per-turn
  /** How far the rope, chain or belt moves in one turn of the drum or sprocket, in inches. */
  public static final double kTravelPerTurnInches = 0.0;

  // GUIDE: moving-stages
  /** How many stages slide, counting the carriage. */
  public static final int kMovingStages = 0;

  // GUIDE: inches-per-turn
  /** How far the carriage moves each time the motor turns once, in inches. */
  public static final double kInchesPerMotorTurn =
      kTravelPerTurnInches * kMovingStages / kGearRatio;

  // GUIDE: carriage-weight
  /** Weight the motor has to lift, in pounds. */
  public static final double kCarriageWeightPounds = 0.0;

  // GUIDE: max-height
  /** The highest the carriage may go, in inches above the bottom. */
  public static final double kMaxHeightInches = 0.0;

  // GUIDE: positions
  /** Where the carriage goes to be safe while driving. */
  public static final double kStowHeightInches = 0.0; // not set

  // GUIDE: current-limit
  /** The most electric current the motor may use, in amps. */
  public static final int kCurrentLimitAmps = {{currentLimit}};

  // GUIDE: speed
  /** The fastest the carriage may move, in inches per second. */
  public static final double kMaxSpeedInchesPerSec = 20.0;

  /** How quickly the carriage may speed up and slow down, in inches per second, every second. */
  public static final double kMaxAccelInchesPerSecSq = 40.0;

//? bottom=switch
  // GUIDE: find-bottom
  /** How gently the motor lowers the carriage while it looks for the bottom switch, in volts. */
  public static final double kFindBottomVolts = 0.5;

//? end
  // GUIDE: gains
  /** Gravity: the volts that hold the carriage still. */
  public static final double kG = 0.0;

  /** Velocity: the volts for each inch per second of speed. */
  public static final double kV = 0.0;

  /** Proportional: the volts for each inch the carriage is away from where it should be. */
  public static final double kP = 0.0;

  /** Derivative: the volts for each inch per second of wrong speed. Calms shaking. */
  public static final double kD = 0.0;
}
