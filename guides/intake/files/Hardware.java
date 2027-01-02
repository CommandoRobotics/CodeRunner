package frc.robot.subsystems.{{package}};

import org.littletonrobotics.junction.AutoLog;

/**
 * A list of what the {{title}} must be able to do, whether it's real or pretend.
 *
 * <p>{@link {{Class}}HardwareReal} does these things with real motors. {@link {{Class}}HardwareSim}
 * only pretends to.
 */
public interface {{Class}}Hardware {
  /** What the {{title}}'s sensors say. AdvantageKit, our logging library, records all of it. */
  @AutoLog
  class {{Class}}Readings {
    /** Is something blocking the beam break's light? */
    public boolean beamBlocked = false;

    /** How much electric current the first roller motor is using, in amps. */
    public double rollerCurrentAmps = 0.0;
//? deploy=arm

    /** Where the intake is, in degrees. */
    public double angleDeg = 0.0;

    /** How fast the intake is swinging, in degrees per second. */
    public double speedDegPerSec = 0.0;

    /** How much electric current the arm motor is using, in amps. */
    public double armCurrentAmps = 0.0;
//? encoder=absolute

    /** The encoder's own reading, before the offset is taken away. */
    public double rawEncoderDeg = 0.0;
//? end
//? end
  }

  /** Called 50 times a second, to fill in the newest readings. */
  default void update({{Class}}Readings readings) {}

  /** Spins the rollers. Positive volts pull a game piece in, negative volts push it out. */
  default void setRollerVoltage(double volts) {}
//? deploy=arm

  /** Swings the intake. Positive volts push it up, negative volts push it down. */
  default void setArmVoltage(double volts) {}
//? end
}
