package frc.robot.subsystems.{{package}};

//? deploy=arm
import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.system.plant.DCMotor;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.simulation.SingleJointedArmSim;

//? end
/** A pretend {{title}}. Run the rollers for a second, and a pretend game piece arrives. */
public class {{Class}}HardwareSim implements {{Class}}Hardware {
  private double m_rollerVolts = 0.0;
  // How far in the pretend game piece is: 0 is outside, 1 is all the way in.
  private double m_pieceIn = 0.0;
//? deploy=arm

  private static final double kLengthMeters = Units.inchesToMeters(kArmLengthInches);
  private static final double kWeightKg = Units.lbsToKilograms(kArmWeightPounds);

  private final SingleJointedArmSim m_sim =
      new SingleJointedArmSim(
          {{armSimMotor}},
          kArmGearRatio,
          SingleJointedArmSim.estimateMOI(kLengthMeters, kWeightKg),
          kLengthMeters,
          Units.degreesToRadians(kDeployedAngleDeg),
          Units.degreesToRadians(kStowedAngleDeg),
          true,
          Units.degreesToRadians(kStowedAngleDeg));
  private double m_armVolts = 0.0;
//? end

  @Override
  public void update({{Class}}Readings readings) {
//? deploy=arm
    m_sim.setInputVoltage(m_armVolts);
    m_sim.update(0.02);
    readings.angleDeg = Units.radiansToDegrees(m_sim.getAngleRads());
    readings.speedDegPerSec = Units.radiansToDegrees(m_sim.getVelocityRadPerSec());
    readings.armCurrentAmps = m_sim.getCurrentDrawAmps();

//? end
    if (m_rollerVolts > 0.0) {
//? deploy=arm
      // Game pieces are on the floor, so a new one can only come in while the intake is down.
      if (m_pieceIn > 0.0 || readings.angleDeg < kDeployedAngleDeg + 10.0) {
        m_pieceIn = Math.min(m_pieceIn + 0.02, 1.0);
      }
//? end
//? deploy=fixed
      m_pieceIn = Math.min(m_pieceIn + 0.02, 1.0);
//? end
//? deploy=gravity
      m_pieceIn = Math.min(m_pieceIn + 0.02, 1.0);
//? end
    } else if (m_rollerVolts < 0.0) {
      m_pieceIn = Math.max(m_pieceIn - 0.04, 0.0);
    }
    readings.beamBlocked = m_pieceIn > 0.99;
  }

  @Override
  public void setRollerVoltage(double volts) {
    m_rollerVolts = volts;
  }
//? deploy=arm

  @Override
  public void setArmVoltage(double volts) {
    m_armVolts = MathUtil.clamp(volts, -12.0, 12.0);
  }
//? end
}
