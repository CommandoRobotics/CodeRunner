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
    /** Where the arm is, in degrees. */
    public double angleDeg = 0.0;

    /** How fast the arm is turning, in degrees per second. */
    public double speedDegPerSec = 0.0;

    /** How much electric current the motor is using, in amps. */
    public double currentAmps = 0.0;
//? encoder=absolute

    /** The encoder's own reading, before the offset is taken away. */
    public double rawEncoderDeg = 0.0;
//? end
  }

  /** Called 50 times a second, to fill in the newest readings. */
  default void update({{Class}}Readings readings) {}

  /** Pushes the arm. Positive volts push it up, negative volts push it down. */
  default void setVoltage(double volts) {}
}
