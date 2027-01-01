package frc.robot.subsystems.{{package}};

/**
 * A list of what the {{title}} must be able to do, whether it's real or pretend.
 *
 * <p>{@link {{Class}}HardwareReal} does these things with a real motor. {@link {{Class}}HardwareSim}
 * only pretends to.
 */
public interface {{Class}}Hardware {
  /** Called 50 times a second, before anything else. */
  default void update() {}

  /** Pushes the arm. Positive volts push it up, negative volts push it down. */
  void setVoltage(double volts);

  /** Where the arm is, in degrees. */
  double getAngleDeg();

  /** How fast the arm is turning, in degrees per second. */
  double getSpeedDegPerSec();

  /** How much electric current the motor is using, in amps. */
  double getCurrentAmps();
//? encoder=absolute

  /** The encoder's own reading, before the offset is taken away. */
  default double getRawEncoderDeg() {
    return 0.0;
  }
//? end
}
