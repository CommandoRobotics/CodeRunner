package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.controller.ElevatorFeedforward;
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

/** The {{title}}. It lifts its carriage to a height and holds still there. */
public class {{Class}} extends SubsystemBase {
  // The real motor on the robot, or the pretend one in the simulator.
  private final {{Class}}Hardware m_hardware =
      switch (RobotParts.chooseHardware("{{Class}}", kInstalled)) {
        case REAL -> new {{Class}}HardwareReal();
        case SIM -> new {{Class}}HardwareSim();
        case REPLAY -> new {{Class}}Hardware() {};
      };

  // The newest readings from the elevator's sensors.
  private final {{Class}}ReadingsAutoLogged m_readings = new {{Class}}ReadingsAutoLogged();

  // Numbers that can be changed from AdvantageScope while the robot runs.
  private final LoggedNetworkNumber m_tunedG = new LoggedNetworkNumber("/Tuning/{{Class}}/kG", kG);
  private final LoggedNetworkNumber m_tunedV = new LoggedNetworkNumber("/Tuning/{{Class}}/kV", kV);
  private final LoggedNetworkNumber m_tunedP = new LoggedNetworkNumber("/Tuning/{{Class}}/kP", kP);
  private final LoggedNetworkNumber m_tunedD = new LoggedNetworkNumber("/Tuning/{{Class}}/kD", kD);

  // Works out the volts that gravity and speed need.
  private final ElevatorFeedforward m_feedforward = new ElevatorFeedforward(0.0, kG, kV);

  // Plans a smooth move, and corrects the carriage when it isn't where the plan says.
  private final ProfiledPIDController m_controller =
      new ProfiledPIDController(
          kP,
          0.0,
          kD,
          new TrapezoidProfile.Constraints(kMaxSpeedInchesPerSec, kMaxAccelInchesPerSecSq));

  private double m_targetInches;
//? bottom=switch

  // The height means nothing until the carriage has touched the switch at the bottom once.
  private boolean m_foundBottom = false;
//? end

  // The stand-in drawing of the elevator: a line that grows.
  private static final double kDrawnBaseMeters = 0.3;
  private final LoggedMechanism2d m_drawing = new LoggedMechanism2d(2.0, 2.5);
  private final LoggedMechanismLigament2d m_drawnElevator =
      m_drawing
          .getRoot("{{Class}} Base", 1.0, 0.1)
          .append(
              new LoggedMechanismLigament2d(
                  "{{Class}}", kDrawnBaseMeters, 90.0, 8.0, new Color8Bit(Color.kOrange)));

  /** Runs 50 times a second for as long as the robot is on. */
  @Override
  public void periodic() {
    m_hardware.update(m_readings);
    Logger.processInputs("{{Class}}", m_readings);
    double heightInches = m_readings.heightInches;
    useTuningNumbers();
//? bottom=switch
    if (m_readings.atBottom) {
      m_foundBottom = true;
    }
//? end

    if (DriverStation.isDisabled()) {
      // Plan to stay wherever the carriage is, so it doesn't jump when the robot is enabled.
      m_controller.reset(heightInches);
//? bottom=switch
      m_targetInches = m_foundBottom ? MathUtil.clamp(heightInches, 0.0, kMaxHeightInches) : 0.0;
//? end
//? bottom=start
      m_targetInches = MathUtil.clamp(heightInches, 0.0, kMaxHeightInches);
//? end
      m_hardware.setVoltage(0.0);
//? bottom=switch
    } else if (!m_foundBottom) {
      // Lower the carriage gently until it presses the switch. Then start planning from there.
      m_controller.reset(0.0);
      m_hardware.setVoltage(m_feedforward.getKg() - kFindBottomVolts);
//? end
    } else {
      double correction = m_controller.calculate(heightInches, m_targetInches);
      double push = m_feedforward.calculate(m_controller.getSetpoint().velocity);
      m_hardware.setVoltage(MathUtil.clamp(push + correction, -12.0, 12.0));
    }

    m_drawnElevator.setLength(kDrawnBaseMeters + Units.inchesToMeters(heightInches));
    Logger.recordOutput("{{Class}}/Drawing", m_drawing);
    Logger.recordOutput("{{Class}}/Target Height", m_targetInches);
    Logger.recordOutput("{{Class}}/Planned Height", m_controller.getSetpoint().position);
    Logger.recordOutput("{{Class}}/Actual Height", heightInches);
    Logger.recordOutput("{{Class}}/Motor Current", m_readings.currentAmps);
//? bottom=switch
    Logger.recordOutput("{{Class}}/At Bottom", m_readings.atBottom);
    Logger.recordOutput("{{Class}}/Found Bottom", m_foundBottom);
//? end
  }

  /** Uses the numbers from AdvantageScope. They're never allowed below 0. */
  private void useTuningNumbers() {
    m_feedforward.setKg(Math.max(m_tunedG.get(), 0.0));
    m_feedforward.setKv(Math.max(m_tunedV.get(), 0.0));
    m_controller.setP(Math.max(m_tunedP.get(), 0.0));
    m_controller.setD(Math.max(m_tunedD.get(), 0.0));
  }

  /** Is the carriage close to where it was last told to go? */
  public boolean isAtTarget() {
//? bottom=switch
    return m_foundBottom && Math.abs(m_readings.heightInches - m_targetInches) < 0.5;
//? end
//? bottom=start
    return Math.abs(m_readings.heightInches - m_targetInches) < 0.5;
//? end
  }

  /** Makes a command that moves the carriage to a height. It finishes when it gets there. */
  public Command moveToCommand(double heightInches) {
    return runOnce(() -> m_targetInches = MathUtil.clamp(heightInches, 0.0, kMaxHeightInches))
        .andThen(run(() -> {}).until(this::isAtTarget));
  }

  // GUIDE: commands
  /** Brings the carriage down so it's safe to drive. */
  public Command stowCommand() {
    return moveToCommand(kStowHeightInches);
  }
}
