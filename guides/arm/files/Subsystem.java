package frc.robot.subsystems.{{package}};

import static frc.robot.subsystems.{{package}}.{{Class}}Constants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.geometry.Pose3d;
import edu.wpi.first.math.geometry.Rotation3d;
import edu.wpi.first.math.trajectory.TrapezoidProfile;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.RobotBase;
import edu.wpi.first.wpilibj.util.Color;
import edu.wpi.first.wpilibj.util.Color8Bit;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import org.littletonrobotics.junction.Logger;
import org.littletonrobotics.junction.mechanism.LoggedMechanism2d;
import org.littletonrobotics.junction.mechanism.LoggedMechanismLigament2d;
import org.littletonrobotics.junction.networktables.LoggedNetworkNumber;

/** The {{title}}: moves to an angle and holds it there. */
public class {{Class}} extends SubsystemBase {
  private final {{Class}}IO io;
  private final {{Class}}IOInputsAutoLogged inputs = new {{Class}}IOInputsAutoLogged();

  // These start at the numbers in {{Class}}Constants. In AdvantageScope's tuning mode they can be
  // changed while the robot runs, but the changes are forgotten when it restarts.
  private final LoggedNetworkNumber tuneG = new LoggedNetworkNumber("/Tuning/{{Class}}/kG", kG);
  private final LoggedNetworkNumber tuneV = new LoggedNetworkNumber("/Tuning/{{Class}}/kV", kV);
  private final LoggedNetworkNumber tuneP = new LoggedNetworkNumber("/Tuning/{{Class}}/kP", kP);
  private final LoggedNetworkNumber tuneD = new LoggedNetworkNumber("/Tuning/{{Class}}/kD", kD);

  // Plans a smooth move: speed up, cruise, slow down.
  private final TrapezoidProfile profile =
      new TrapezoidProfile(
          new TrapezoidProfile.Constraints(kMaxSpeedDegPerSec, kMaxAccelDegPerSecSq));
  private TrapezoidProfile.State planned = new TrapezoidProfile.State(kStartAngleDeg, 0.0);
  private double targetDeg = kStartAngleDeg;

  // The placeholder drawing for AdvantageScope: a post with a line that swings.
  private final LoggedMechanism2d drawing = new LoggedMechanism2d(2.0, 2.0);
  private final LoggedMechanismLigament2d drawnArm =
      drawing
          .getRoot("{{Class}}Pivot", 1.0, 0.6)
          .append(
              new LoggedMechanismLigament2d(
                  "{{Class}}",
                  Units.inchesToMeters(kArmLengthInches),
                  kStartAngleDeg,
                  8.0,
                  new Color8Bit(Color.kOrange)));

  public {{Class}}({{Class}}IO io) {
    this.io = io;
  }

  /** Makes the real {{title}} on the robot, or the pretend one in the simulator. */
  public static {{Class}} create() {
    return new {{Class}}(RobotBase.isReal() ? new {{Class}}IOSpark() : new {{Class}}IOSim());
  }

  @Override
  public void periodic() {
    io.updateInputs(inputs);
    Logger.processInputs("{{Class}}", inputs);

    if (DriverStation.isDisabled()) {
      // Start from wherever the arm is, so it doesn't jump when the robot is enabled.
      planned = new TrapezoidProfile.State(inputs.angleDeg, 0.0);
      targetDeg = MathUtil.clamp(inputs.angleDeg, kMinAngleDeg, kMaxAngleDeg);
      io.setVoltage(0.0);
    } else {
      planned = profile.calculate(0.02, planned, new TrapezoidProfile.State(targetDeg, 0.0));
      io.setVoltage(volts());
    }

    drawnArm.setAngle(inputs.angleDeg);
    Logger.recordOutput("{{Class}}/Drawing", drawing);
    // Where a real 3D model of the arm should be. Replaces the drawing once there is one.
    Logger.recordOutput(
        "{{Class}}/Pose3d",
        new Pose3d(0.0, 0.0, 0.6, new Rotation3d(0.0, -Math.toRadians(inputs.angleDeg), 0.0)));
    Logger.recordOutput("{{Class}}/TargetDeg", targetDeg);
    Logger.recordOutput("{{Class}}/PlannedDeg", planned.position);
    Logger.recordOutput("{{Class}}/ActualDeg", inputs.angleDeg);
    Logger.recordOutput("{{Class}}/ErrorDeg", planned.position - inputs.angleDeg);
  }

  /** How hard to push right now. */
  private double volts() {
    // Gravity pulls hardest when the arm points straight out, and not at all straight up.
    double gravity = tuneG.get() * Math.cos(Math.toRadians(inputs.angleDeg));
    double speed = tuneV.get() * planned.velocity;
    double correction =
        tuneP.get() * (planned.position - inputs.angleDeg)
            + tuneD.get() * (planned.velocity - inputs.velocityDegPerSec);
    return MathUtil.clamp(gravity + speed + correction, -12.0, 12.0);
  }

  /** Moves to an angle and stays there, even after the command ends. */
  public Command goTo(double angleDeg) {
    return runOnce(() -> targetDeg = MathUtil.clamp(angleDeg, kMinAngleDeg, kMaxAngleDeg));
  }

  // GUIDE: commands
  /** Tucks the arm in for driving. */
  public Command stow() {
    return goTo(kStowAngleDeg);
  }
}
