package frc.robot.subsystems.{{package}};

import org.littletonrobotics.junction.AutoLog;

/**
 * A list of what the {{title}} must be able to do, whether it's real or pretend.
 *
 * <p>{@link {{Class}}HardwareReal} does these things with a real motor. {@link {{Class}}HardwareSim}
 * only pretends to.
 */
public interface {{Class}}Hardware {
  /** What the {{title}}'s sensors say. AdvantageKit, our logging library, records all of it. */
  @AutoLog
  class {{Class}}Readings {
    /** How high the carriage is, in inches above the bottom. */
    public double heightInches = 0.0;

    /** How fast the carriage is moving, in inches per second. */
    public double speedInchesPerSec = 0.0;

    /** How much electric current the motor is using, in amps. */
    public double currentAmps = 0.0;
//? bottom=switch

    /** Is the carriage pressing the switch at the bottom? */
    public boolean atBottom = false;
//? end
  }

  /** Called 50 times a second, to fill in the newest readings. */
  default void update({{Class}}Readings readings) {}

  /** Pushes the carriage. Positive volts push it up, negative volts push it down. */
  default void setVoltage(double volts) {}
}
