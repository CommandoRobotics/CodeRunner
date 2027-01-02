package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.system.plant.DCMotor;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.simulation.ElevatorSim;

/** A pretend {{title}}, with real gravity and a realistic motor. */
public class {{Class}}HardwareSim implements {{Class}}Hardware {
  // The size of a drum that would lift the carriage directly, with no stages in between.
  private static final double kDrumRadiusMeters =
      Units.inchesToMeters(kTravelPerTurnInches * kMovingStages) / (2.0 * Math.PI);

  private final ElevatorSim m_sim =
      new ElevatorSim(
          {{simMotor}},
          kGearRatio,
          Units.lbsToKilograms(kCarriageWeightPounds),
          kDrumRadiusMeters,
          0.0,
          Units.inchesToMeters(kMaxHeightInches),
          true,
          0.0);
  private double m_volts = 0.0;

  @Override
  public void update({{Class}}Readings readings) {
    m_sim.setInputVoltage(m_volts);
    m_sim.update(0.02);
    readings.heightInches = Units.metersToInches(m_sim.getPositionMeters());
    readings.speedInchesPerSec = Units.metersToInches(m_sim.getVelocityMetersPerSecond());
    readings.currentAmps = m_sim.getCurrentDrawAmps();
//? bottom=switch
    readings.atBottom = m_sim.hasHitLowerLimit();
//? end
  }

  @Override
  public void setVoltage(double volts) {
    m_volts = MathUtil.clamp(volts, -12.0, 12.0);
  }
}
