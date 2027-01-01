package frc.robot.subsystems.{{package}};

import org.littletonrobotics.junction.AutoLog;

/**
 * What the {{title}} code needs from its hardware. There are two versions: {@link {{Class}}IOSpark}
 * talks to the real motor and {@link {{Class}}IOSim} pretends to be one.
 */
public interface {{Class}}IO {
  @AutoLog
  public static class {{Class}}IOInputs {
    public double angleDeg = {{Class}}Constants.kStartAngleDeg;
    public double velocityDegPerSec = 0.0;
    public double appliedVolts = 0.0;
    public double currentAmps = 0.0;
  }

  /** Reads the sensors. Called once per loop. */
  public default void updateInputs({{Class}}IOInputs inputs) {}

  /** Runs the motor. Positive volts raise the arm. */
  public default void setVoltage(double volts) {}
}
