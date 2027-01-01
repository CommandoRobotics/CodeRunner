package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.controller.ArmFeedforward;
import edu.wpi.first.math.controller.ProfiledPIDController;
import edu.wpi.first.math.trajectory.TrapezoidProfile;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.smartdashboard.Mechanism2d;
import edu.wpi.first.wpilibj.smartdashboard.MechanismLigament2d;
import edu.wpi.first.wpilibj.smartdashboard.SmartDashboard;
import edu.wpi.first.wpilibj.util.Color;
import edu.wpi.first.wpilibj.util.Color8Bit;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import frc.robot.util.RobotParts;

/** The {{title}}. It swings to an angle and holds still there. */
public class {{Class}} extends SubsystemBase {
  // The real motor on the robot, or the pretend one in the simulator.
  private final {{Class}}Hardware m_hardware =
      RobotParts.useRealHardware("{{Class}}", kInstalled)
          ? new {{Class}}HardwareReal()
          : new {{Class}}HardwareSim();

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
  private final Mechanism2d m_drawing = new Mechanism2d(2.0, 2.0);
  private final MechanismLigament2d m_drawnArm =
      m_drawing
          .getRoot("{{Class}} Pivot", 1.0, 0.6)
          .append(
              new MechanismLigament2d(
                  "{{Class}}",
                  Units.inchesToMeters(kArmLengthInches),
                  0.0,
                  8.0,
                  new Color8Bit(Color.kOrange)));

  public {{Class}}() {
    SmartDashboard.putData("{{Class}}/Drawing", m_drawing);
    SmartDashboard.putNumber("{{Class}}/kG", kG);
    SmartDashboard.putNumber("{{Class}}/kV", kV);
    SmartDashboard.putNumber("{{Class}}/kP", kP);
    SmartDashboard.putNumber("{{Class}}/kD", kD);
  }

  /** Runs 50 times a second for as long as the robot is on. */
  @Override
  public void periodic() {
    m_hardware.update();
    double angleDeg = m_hardware.getAngleDeg();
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
    SmartDashboard.putNumber("{{Class}}/Target Angle", m_targetDeg);
    SmartDashboard.putNumber("{{Class}}/Planned Angle", m_controller.getSetpoint().position);
    SmartDashboard.putNumber("{{Class}}/Actual Angle", angleDeg);
    SmartDashboard.putNumber("{{Class}}/Motor Current", m_hardware.getCurrentAmps());
//? encoder=absolute
    SmartDashboard.putNumber("{{Class}}/Raw Encoder", m_hardware.getRawEncoderDeg());
//? end
  }

  /** Lets the tuning numbers be changed from AdvantageScope while the robot runs. */
  private void useTuningNumbers() {
    m_feedforward.setKg(tuningNumber("{{Class}}/kG", kG));
    m_feedforward.setKv(tuningNumber("{{Class}}/kV", kV));
    m_controller.setP(tuningNumber("{{Class}}/kP", kP));
    m_controller.setD(tuningNumber("{{Class}}/kD", kD));
  }

  private double tuningNumber(String name, double normal) {
    return Math.max(SmartDashboard.getNumber(name, normal), 0.0);
  }

  /** Is the arm close to where it was last told to go? */
  public boolean isAtTarget() {
    return Math.abs(m_hardware.getAngleDeg() - m_targetDeg) < 2.0;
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
