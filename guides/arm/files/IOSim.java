package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.system.plant.DCMotor;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.simulation.SingleJointedArmSim;

/** A pretend {{title}} with real gravity and motor behavior, for the simulator. */
public class {{Class}}IOSim implements {{Class}}IO {
  private static final double kLengthMeters = Units.inchesToMeters(kArmLengthInches);
  private static final double kMassKg = Units.lbsToKilograms(kArmWeightPounds);

  private final SingleJointedArmSim sim =
      new SingleJointedArmSim(
          DCMotor.getNEO(1),
          kGearRatio,
          SingleJointedArmSim.estimateMOI(kLengthMeters, kMassKg),
          kLengthMeters,
          Units.degreesToRadians(kMinAngleDeg),
          Units.degreesToRadians(kMaxAngleDeg),
          true,
          Units.degreesToRadians(kStartAngleDeg));
  private double volts = 0.0;

  @Override
  public void updateInputs({{Class}}IOInputs inputs) {
    sim.setInputVoltage(volts);
    sim.update(0.02);
    inputs.angleDeg = Units.radiansToDegrees(sim.getAngleRads());
    inputs.velocityDegPerSec = Units.radiansToDegrees(sim.getVelocityRadPerSec());
    inputs.appliedVolts = volts;
    inputs.currentAmps = sim.getCurrentDrawAmps();
  }

  @Override
  public void setVoltage(double volts) {
    this.volts = MathUtil.clamp(volts, -12.0, 12.0);
  }
}
