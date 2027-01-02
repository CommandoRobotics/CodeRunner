package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.controller.ArmFeedforward;
import edu.wpi.first.math.controller.ProfiledPIDController;
import edu.wpi.first.math.trajectory.TrapezoidProfile;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.util.Color;
import edu.wpi.first.wpilibj.util.Color8Bit;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import frc.robot.util.RobotParts;
import org.littletonrobotics.junction.Logger;
import org.littletonrobotics.junction.mechanism.LoggedMechanism2d;
import org.littletonrobotics.junction.mechanism.LoggedMechanismLigament2d;
import org.littletonrobotics.junction.networktables.LoggedNetworkNumber;

/** The {{title}}. It swings to an angle and holds still there. */
public class {{Class}} extends SubsystemBase {
  // The real motor on the robot, or the pretend one in the simulator.
  private final {{Class}}Hardware m_hardware =
      switch (RobotParts.chooseHardware("{{Class}}", kInstalled)) {
        case REAL -> new {{Class}}HardwareReal();
        case SIM -> new {{Class}}HardwareSim();
        case REPLAY -> new {{Class}}Hardware() {};
      };

  // The newest readings from the arm's sensors.
  private final {{Class}}ReadingsAutoLogged m_readings = new {{Class}}ReadingsAutoLogged();

  // Numbers that can be changed from AdvantageScope while the robot runs.
  private final LoggedNetworkNumber m_tunedG = new LoggedNetworkNumber("/Tuning/{{Class}}/kG", kG);
  private final LoggedNetworkNumber m_tunedV = new LoggedNetworkNumber("/Tuning/{{Class}}/kV", kV);
  private final LoggedNetworkNumber m_tunedP = new LoggedNetworkNumber("/Tuning/{{Class}}/kP", kP);
  private final LoggedNetworkNumber m_tunedD = new LoggedNetworkNumber("/Tuning/{{Class}}/kD", kD);

  // Works out the volts that gravity and speed need.
  private final ArmFeedforward m_feedforward = new ArmFeedforward(0.0, kG, kV);

  // Plans a smooth move, and corrects the arm when it isn't where the plan says.
  private final ProfiledPIDController m_controller =
      new ProfiledPIDController(
          kP,
          0.0,
          kD,
          new TrapezoidProfile.Constraints(kMaxSpeedDegPerSec, kMaxAccelDegPerSecSq));

  private double m_targetDeg;

  // The stand-in drawing of the arm: a line that swings.
  private final LoggedMechanism2d m_drawing = new LoggedMechanism2d(2.0, 2.0);
  private final LoggedMechanismLigament2d m_drawnArm =
      m_drawing
          .getRoot("{{Class}} Pivot", 1.0, 0.6)
          .append(
              new LoggedMechanismLigament2d(
                  "{{Class}}",
                  Units.inchesToMeters(kArmLengthInches),
                  0.0,
                  8.0,
                  new Color8Bit(Color.kOrange)));

  /** Runs 50 times a second for as long as the robot is on. */
  @Override
  public void periodic() {
    m_hardware.update(m_readings);
    Logger.processInputs("{{Class}}", m_readings);
    double angleDeg = m_readings.angleDeg;
    useTuningNumbers();

    if (DriverStation.isDisabled()) {
      // Plan to stay wherever the arm is, so it doesn't jump when the robot is enabled.
      m_controller.reset(angleDeg);
      m_targetDeg = MathUtil.clamp(angleDeg, kMinAngleDeg, kMaxAngleDeg);
      m_hardware.setVoltage(0.0);
    } else {
      double correction = m_controller.calculate(angleDeg, m_targetDeg);
      double push =
          m_feedforward.calculate(Math.toRadians(angleDeg), m_controller.getSetpoint().velocity);
      m_hardware.setVoltage(MathUtil.clamp(push + correction, -12.0, 12.0));
    }

    m_drawnArm.setAngle(angleDeg);
    Logger.recordOutput("{{Class}}/Drawing", m_drawing);
    Logger.recordOutput("{{Class}}/Target Angle", m_targetDeg);
    Logger.recordOutput("{{Class}}/Planned Angle", m_controller.getSetpoint().position);
    Logger.recordOutput("{{Class}}/Actual Angle", angleDeg);
    Logger.recordOutput("{{Class}}/Motor Current", m_readings.currentAmps);
//? encoder=absolute
    Logger.recordOutput("{{Class}}/Raw Encoder", m_readings.rawEncoderDeg);
//? end
  }

  /** Uses the numbers from AdvantageScope. They're never allowed below 0. */
  private void useTuningNumbers() {
    m_feedforward.setKg(Math.max(m_tunedG.get(), 0.0));
    m_feedforward.setKv(Math.max(m_tunedV.get(), 0.0));
    m_controller.setP(Math.max(m_tunedP.get(), 0.0));
    m_controller.setD(Math.max(m_tunedD.get(), 0.0));
  }

  /** Is the arm close to where it was last told to go? */
  public boolean isAtTarget() {
    return Math.abs(m_readings.angleDeg - m_targetDeg) < 2.0;
  }

  /** Makes a command that swings the arm to an angle. It finishes when the arm gets there. */
  public Command moveToCommand(double angleDeg) {
    return runOnce(() -> m_targetDeg = MathUtil.clamp(angleDeg, kMinAngleDeg, kMaxAngleDeg))
        .andThen(run(() -> {}).until(this::isAtTarget));
  }

  // GUIDE: commands
  /** Tucks the arm away so it's safe to drive. */
  public Command stowCommand() {
    return moveToCommand(kStowAngleDeg);
  }
}
