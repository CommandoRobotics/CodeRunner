package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

//? deploy=arm
import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.controller.ArmFeedforward;
import edu.wpi.first.math.controller.ProfiledPIDController;
import edu.wpi.first.math.trajectory.TrapezoidProfile;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.DriverStation;
//? end
import edu.wpi.first.wpilibj.util.Color;
import edu.wpi.first.wpilibj.util.Color8Bit;
import edu.wpi.first.wpilibj2.command.Command;
//? deploy=arm
import edu.wpi.first.wpilibj2.command.Commands;
//? end
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import frc.robot.util.RobotParts;
import org.littletonrobotics.junction.Logger;
import org.littletonrobotics.junction.mechanism.LoggedMechanism2d;
import org.littletonrobotics.junction.mechanism.LoggedMechanismLigament2d;
//? deploy=arm
import org.littletonrobotics.junction.networktables.LoggedNetworkNumber;
//? end

/** The {{title}}. Its rollers pull game pieces in and push them out. */
public class {{Class}} extends SubsystemBase {
  // The real motors on the robot, or the pretend ones in the simulator.
  private final {{Class}}Hardware m_hardware =
      switch (RobotParts.chooseHardware("{{Class}}", kInstalled)) {
        case REAL -> new {{Class}}HardwareReal();
        case SIM -> new {{Class}}HardwareSim();
        case REPLAY -> new {{Class}}Hardware() {};
      };

  // The newest readings from the intake's sensors.
  private final {{Class}}ReadingsAutoLogged m_readings = new {{Class}}ReadingsAutoLogged();

  private double m_rollerVolts = 0.0;
//? deploy=arm

  // Numbers that can be changed from AdvantageScope while the robot runs.
  private final LoggedNetworkNumber m_tunedG = new LoggedNetworkNumber("/Tuning/{{Class}}/kG", kG);
  private final LoggedNetworkNumber m_tunedV = new LoggedNetworkNumber("/Tuning/{{Class}}/kV", kV);
  private final LoggedNetworkNumber m_tunedP = new LoggedNetworkNumber("/Tuning/{{Class}}/kP", kP);
  private final LoggedNetworkNumber m_tunedD = new LoggedNetworkNumber("/Tuning/{{Class}}/kD", kD);

  // Works out the volts that gravity and speed need.
  private final ArmFeedforward m_feedforward = new ArmFeedforward(0.0, kG, kV);

  // Plans a smooth swing, and corrects the intake when it isn't where the plan says.
  private final ProfiledPIDController m_controller =
      new ProfiledPIDController(
          kP,
          0.0,
          kD,
          new TrapezoidProfile.Constraints(kMaxSpeedDegPerSec, kMaxAccelDegPerSecSq));

  private double m_targetDeg;
//? end

  // The stand-in drawing of the intake: a line that spins, and turns green with a game piece in.
  private final LoggedMechanism2d m_drawing = new LoggedMechanism2d(1.2, 1.2);
//? deploy=arm
  private final LoggedMechanismLigament2d m_drawnArm =
      m_drawing
          .getRoot("{{Class}} Pivot", 0.4, 0.4)
          .append(
              new LoggedMechanismLigament2d(
                  "{{Class}} Arm",
                  Units.inchesToMeters(kArmLengthInches),
                  0.0,
                  8.0,
                  new Color8Bit(Color.kGray)));
  private final LoggedMechanismLigament2d m_drawnRoller =
      m_drawnArm.append(
          new LoggedMechanismLigament2d(
              "{{Class}} Roller", 0.15, 0.0, 8.0, new Color8Bit(Color.kOrange)));
//? end
//? deploy=fixed
  private final LoggedMechanismLigament2d m_drawnRoller =
      m_drawing
          .getRoot("{{Class}} Pivot", 0.6, 0.6)
          .append(
              new LoggedMechanismLigament2d(
                  "{{Class}} Roller", 0.5, 0.0, 8.0, new Color8Bit(Color.kOrange)));
//? end
//? deploy=gravity
  private final LoggedMechanismLigament2d m_drawnRoller =
      m_drawing
          .getRoot("{{Class}} Pivot", 0.6, 0.6)
          .append(
              new LoggedMechanismLigament2d(
                  "{{Class}} Roller", 0.5, 0.0, 8.0, new Color8Bit(Color.kOrange)));
//? end

  /** Runs 50 times a second for as long as the robot is on. */
  @Override
  public void periodic() {
    m_hardware.update(m_readings);
    Logger.processInputs("{{Class}}", m_readings);
    m_hardware.setRollerVoltage(m_rollerVolts);
//? deploy=arm
    swing();
//? end

    m_drawnRoller.setAngle(m_drawnRoller.getAngle() - 2.0 * m_rollerVolts);
    m_drawnRoller.setColor(new Color8Bit(hasPiece() ? Color.kLime : Color.kOrange));
    Logger.recordOutput("{{Class}}/Drawing", m_drawing);
    Logger.recordOutput("{{Class}}/Has Piece", hasPiece());
    Logger.recordOutput("{{Class}}/Roller Volts", m_rollerVolts);
    Logger.recordOutput("{{Class}}/Roller Current", m_readings.rollerCurrentAmps);
  }
//? deploy=arm

  /** Moves the intake toward its target angle, and holds it there. */
  private void swing() {
    double angleDeg = m_readings.angleDeg;
    // The numbers from AdvantageScope. They're never allowed below 0.
    m_feedforward.setKg(Math.max(m_tunedG.get(), 0.0));
    m_feedforward.setKv(Math.max(m_tunedV.get(), 0.0));
    m_controller.setP(Math.max(m_tunedP.get(), 0.0));
    m_controller.setD(Math.max(m_tunedD.get(), 0.0));

    if (DriverStation.isDisabled()) {
      // Plan to stay wherever the intake is, so it doesn't jump when the robot is enabled.
      m_controller.reset(angleDeg);
      m_targetDeg = MathUtil.clamp(angleDeg, kDeployedAngleDeg, kStowedAngleDeg);
      m_hardware.setArmVoltage(0.0);
    } else {
      double correction = m_controller.calculate(angleDeg, m_targetDeg);
      double push =
          m_feedforward.calculate(Math.toRadians(angleDeg), m_controller.getSetpoint().velocity);
      m_hardware.setArmVoltage(MathUtil.clamp(push + correction, -12.0, 12.0));
    }

    m_drawnArm.setAngle(angleDeg);
    Logger.recordOutput("{{Class}}/Target Angle", m_targetDeg);
    Logger.recordOutput("{{Class}}/Planned Angle", m_controller.getSetpoint().position);
    Logger.recordOutput("{{Class}}/Actual Angle", angleDeg);
    Logger.recordOutput("{{Class}}/Arm Current", m_readings.armCurrentAmps);
//? encoder=absolute
    Logger.recordOutput("{{Class}}/Raw Encoder", m_readings.rawEncoderDeg);
//? end
  }

  /** Is the intake close to where it was last told to swing? */
  public boolean isAtTarget() {
    return Math.abs(m_readings.angleDeg - m_targetDeg) < 2.0;
  }
//? end

  /** Is there a game piece in the intake? */
  public boolean hasPiece() {
    return m_readings.beamBlocked;
  }

  /** Makes a command that spins the rollers until it's stopped. */
  public Command rollCommand(double volts) {
    return startEnd(() -> m_rollerVolts = volts, () -> m_rollerVolts = 0.0);
  }

  // GUIDE: commands
  /** Pulls a game piece in. */
  public Command intakeCommand() {
    return rollCommand(kIntakeVolts);
  }
//? deploy=arm

  /**
   * Makes a command that swings the intake to an angle, and finishes when it gets there. The intake
   * stays there afterward. The rollers keep doing whatever they were doing.
   */
  public Command swingToCommand(double angleDeg) {
    return Commands.runOnce(
            () -> m_targetDeg = MathUtil.clamp(angleDeg, kDeployedAngleDeg, kStowedAngleDeg))
        .andThen(Commands.waitUntil(this::isAtTarget));
  }

  // GUIDE: swing-commands
  /** Swings the intake down, ready for game pieces. It stays down until it's stowed. */
  public Command deployCommand() {
    return swingToCommand(kDeployedAngleDeg);
  }
//? end
}
