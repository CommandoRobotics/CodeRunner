package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.system.plant.DCMotor;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.simulation.SingleJointedArmSim;

/** A pretend {{title}}, with real gravity and a realistic motor. */
public class {{Class}}HardwareSim implements {{Class}}Hardware {
  private static final double kLengthMeters = Units.inchesToMeters(kArmLengthInches);
  private static final double kWeightKg = Units.lbsToKilograms(kArmWeightPounds);

  private final SingleJointedArmSim m_sim =
      new SingleJointedArmSim(
          {{simMotor}},
          kGearRatio,
          SingleJointedArmSim.estimateMOI(kLengthMeters, kWeightKg),
          kLengthMeters,
          Units.degreesToRadians(kMinAngleDeg),
          Units.degreesToRadians(kMaxAngleDeg),
          true,
          Units.degreesToRadians({{simStart}}));
  private double m_volts = 0.0;

  @Override
  public void update() {
    m_sim.setInputVoltage(m_volts);
    m_sim.update(0.02);
  }

  @Override
  public void setVoltage(double volts) {
    m_volts = MathUtil.clamp(volts, -12.0, 12.0);
  }

  @Override
  public double getAngleDeg() {
    return Units.radiansToDegrees(m_sim.getAngleRads());
  }

  @Override
  public double getSpeedDegPerSec() {
    return Units.radiansToDegrees(m_sim.getVelocityRadPerSec());
  }

  @Override
  public double getCurrentAmps() {
    return m_sim.getCurrentDrawAmps();
  }
}
