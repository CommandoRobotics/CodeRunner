// Copyright (c) 2021-2026 Littleton Robotics
// http://github.com/Mechanical-Advantage
//
// Use of this source code is governed by a BSD
// license that can be found in AdvantageKit-License.md, in this folder.
// Changed by FRC 5889.

package frc.robot.subsystems.drive;

import static frc.robot.subsystems.drive.DriveConstants.*;

import edu.wpi.first.hal.FRCNetComm.tInstances;
import edu.wpi.first.hal.FRCNetComm.tResourceType;
import edu.wpi.first.hal.HAL;
import edu.wpi.first.math.Matrix;
import edu.wpi.first.math.estimator.SwerveDrivePoseEstimator;
import edu.wpi.first.math.geometry.Pose2d;
import edu.wpi.first.math.geometry.Rotation2d;
import edu.wpi.first.math.geometry.Twist2d;
import edu.wpi.first.math.kinematics.ChassisSpeeds;
import edu.wpi.first.math.kinematics.SwerveDriveKinematics;
import edu.wpi.first.math.kinematics.SwerveModulePosition;
import edu.wpi.first.math.kinematics.SwerveModuleState;
import edu.wpi.first.math.numbers.N1;
import edu.wpi.first.math.numbers.N3;
import edu.wpi.first.wpilibj.Alert;
import edu.wpi.first.wpilibj.Alert.AlertType;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.Command.InterruptionBehavior;
import edu.wpi.first.wpilibj2.command.Commands;
import edu.wpi.first.wpilibj2.command.SubsystemBase;
import edu.wpi.first.wpilibj2.command.button.CommandXboxController;
import edu.wpi.first.wpilibj2.command.button.RobotModeTriggers;
import frc.robot.Constants.Mode;
import frc.robot.util.RobotParts;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantLock;
import org.littletonrobotics.junction.AutoLogOutput;
import org.littletonrobotics.junction.Logger;
import org.littletonrobotics.junction.networktables.LoggedNetworkNumber;

/**
 * The swerve drive: four wheels that can each drive and point in any direction.
 *
 * <p>Code that drives the robot by itself, such as PathPlanner, needs four things from here: {@link
 * #getPose}, {@link #setPose}, {@link #getChassisSpeeds} and {@link #runVelocity}.
 */
public class Drive extends SubsystemBase {
  static final Lock odometryLock = new ReentrantLock();
  private final GyroIO gyroIO;
  private final GyroIOInputsAutoLogged gyroInputs = new GyroIOInputsAutoLogged();
  private final Module[] modules = new Module[4]; // Front left, front right, back left, back right
  private final Mode hardware = RobotParts.chooseHardware("Drive", kInstalled);
  private final Alert gyroDisconnectedAlert =
      new Alert("The gyro isn't answering. Using the wheels to guess the angle.", AlertType.kError);

  // Numbers that can be changed from AdvantageScope while the robot runs. The pretend robot has
  // its own numbers, and ignores these.
  private final LoggedNetworkNumber tunedDriveP =
      new LoggedNetworkNumber("/Tuning/Drive/Drive kP", kDriveP);
  private final LoggedNetworkNumber tunedSteerP =
      new LoggedNetworkNumber("/Tuning/Drive/Steer kP", kSteerP);
  private final LoggedNetworkNumber tunedSteerD =
      new LoggedNetworkNumber("/Tuning/Drive/Steer kD", kSteerD);
  private double lastDriveP = kDriveP;
  private double lastSteerP = kSteerP;
  private double lastSteerD = kSteerD;

  private double topSpeed = 0.0;

  private SwerveDriveKinematics kinematics = new SwerveDriveKinematics(kModuleTranslations);
  private Rotation2d rawGyroRotation = Rotation2d.kZero;
  private SwerveModulePosition[] lastModulePositions = // For delta tracking
      new SwerveModulePosition[] {
        new SwerveModulePosition(),
        new SwerveModulePosition(),
        new SwerveModulePosition(),
        new SwerveModulePosition()
      };
  private SwerveDrivePoseEstimator poseEstimator =
      new SwerveDrivePoseEstimator(kinematics, rawGyroRotation, lastModulePositions, Pose2d.kZero);

  public Drive() {
    gyroIO =
        switch (hardware) {
          case REAL -> new {{gyroClass}}();
          case SIM, REPLAY -> new GyroIO() {};
        };
    for (int i = 0; i < 4; i++) {
      modules[i] =
          new Module(
              switch (hardware) {
                case REAL -> new ModuleIOSpark(i);
                case SIM -> new ModuleIOSim();
                case REPLAY -> new ModuleIO() {};
              },
              i);
    }

    // Usage reporting for swerve template
    HAL.report(tResourceType.kResourceType_RobotDrive, tInstances.kRobotDriveSwerve_AdvantageKit);

    // Start odometry thread
    SparkOdometryThread.getInstance().start();
  }

  @Override
  public void periodic() {
    odometryLock.lock(); // Prevents odometry updates while reading data
    gyroIO.updateInputs(gyroInputs);
    Logger.processInputs("Drive/Gyro", gyroInputs);
    for (var module : modules) {
      module.periodic();
    }
    odometryLock.unlock();
    useTuningNumbers();

    // Stop moving when disabled
    if (DriverStation.isDisabled()) {
      for (var module : modules) {
        module.stop();
      }
    }

    // Log empty setpoint states when disabled
    if (DriverStation.isDisabled()) {
      Logger.recordOutput("Drive/Wanted Wheels", new SwerveModuleState[] {});
    }

    // Update odometry
    double[] sampleTimestamps =
        modules[0].getOdometryTimestamps(); // All signals are sampled together
    int sampleCount = sampleTimestamps.length;
    for (int i = 0; i < sampleCount; i++) {
      // Read wheel positions and deltas from each module
      SwerveModulePosition[] modulePositions = new SwerveModulePosition[4];
      SwerveModulePosition[] moduleDeltas = new SwerveModulePosition[4];
      for (int moduleIndex = 0; moduleIndex < 4; moduleIndex++) {
        modulePositions[moduleIndex] = modules[moduleIndex].getOdometryPositions()[i];
        moduleDeltas[moduleIndex] =
            new SwerveModulePosition(
                modulePositions[moduleIndex].distanceMeters
                    - lastModulePositions[moduleIndex].distanceMeters,
                modulePositions[moduleIndex].angle);
        lastModulePositions[moduleIndex] = modulePositions[moduleIndex];
      }

      // Update gyro angle
      if (gyroInputs.connected) {
        // Use the real gyro angle
        rawGyroRotation = gyroInputs.odometryYawPositions[i];
      } else {
        // Use the angle delta from the kinematics and module deltas
        Twist2d twist = kinematics.toTwist2d(moduleDeltas);
        rawGyroRotation = rawGyroRotation.plus(new Rotation2d(twist.dtheta));
      }

      // Apply update
      poseEstimator.updateWithTime(sampleTimestamps[i], rawGyroRotation, modulePositions);
    }

    // Update gyro alert
    gyroDisconnectedAlert.set(!gyroInputs.connected && hardware != Mode.SIM);

    // The values people look at in AdvantageScope
    Logger.recordOutput("Drive/Robot Angle", getRotation().getDegrees());
    ChassisSpeeds speeds = getChassisSpeeds();
    double speed = Math.hypot(speeds.vxMetersPerSecond, speeds.vyMetersPerSecond);
    topSpeed = DriverStation.isEnabled() ? Math.max(topSpeed, speed) : topSpeed;
    Logger.recordOutput("Drive/Measured/Speed", speed);
    Logger.recordOutput("Drive/Measured/Top Speed", topSpeed);
  }

  /** Passes on any number that was changed in AdvantageScope. */
  private void useTuningNumbers() {
    double driveP = tunedDriveP.get();
    double steerP = tunedSteerP.get();
    double steerD = tunedSteerD.get();
    if (driveP == lastDriveP && steerP == lastSteerP && steerD == lastSteerD) return;
    lastDriveP = driveP;
    lastSteerP = steerP;
    lastSteerD = steerD;
    for (var module : modules) {
      module.setGains(driveP, steerP, steerD);
    }
  }

  /**
   * Runs the drive at the desired velocity.
   *
   * @param speeds Speeds in meters/sec
   */
  public void runVelocity(ChassisSpeeds speeds) {
    // Calculate module setpoints
    ChassisSpeeds discreteSpeeds = ChassisSpeeds.discretize(speeds, 0.02);
    SwerveModuleState[] setpointStates = kinematics.toSwerveModuleStates(discreteSpeeds);
    SwerveDriveKinematics.desaturateWheelSpeeds(setpointStates, kMaxSpeedMetersPerSec);

    Logger.recordOutput("Drive/Wanted Movement", discreteSpeeds);

    // Send setpoints to modules
    for (int i = 0; i < 4; i++) {
      modules[i].runSetpoint(setpointStates[i]);
    }

    // Log optimized setpoints (runSetpoint mutates each state)
    Logger.recordOutput("Drive/Wanted Wheels", setpointStates);
  }

  /** Runs the drive in a straight line with the specified drive output. */
  public void runCharacterization(double output) {
    for (int i = 0; i < 4; i++) {
      modules[i].runCharacterization(output);
    }
  }

  /** Stops the drive. */
  public void stop() {
    runVelocity(new ChassisSpeeds());
  }

  /**
   * Stops the drive and turns the modules to an X arrangement to resist movement. The modules will
   * return to their normal orientations the next time a nonzero velocity is requested.
   */
  public void stopWithX() {
    Rotation2d[] headings = new Rotation2d[4];
    for (int i = 0; i < 4; i++) {
      headings[i] = kModuleTranslations[i].getAngle();
    }
    kinematics.resetHeadings(headings);
    stop();
  }

  /** Lets the driver drive with both sticks. Left stick: move. Right stick: turn. */
  public Command sticksCommand(CommandXboxController controller) {
    return DriveCommands.joystickDrive(this, controller, kDriverSpeed);
  }

  /** The same as {@link #sticksCommand}, but slow, for lining up carefully. */
  public Command slowSticksCommand(CommandXboxController controller) {
    return DriveCommands.joystickDrive(this, controller, kDriverSpeed * kSlowSpeed);
  }

  /** Points the wheels at each other in an X, so the robot is hard to push. Driving undoes it. */
  public Command lockWheelsCommand() {
    return runOnce(this::stopWithX);
  }

  /** Makes the way the robot faces right now count as forward, away from the driver. */
  public Command resetForwardCommand() {
    return Commands.runOnce(
            () -> setPose(new Pose2d(getPose().getTranslation(), DriveCommands.awayFromDriver())))
        .ignoringDisable(true);
  }

  /**
   * Adds the buttons that measure the robot. They only work in Test mode, and only while held. X
   * measures kS and kV, and Start measures the wheels.
   */
  public void addMeasuringButtons(CommandXboxController controller) {
    // kCancelIncoming: pressing X also asks to lock the wheels, which has to wait its turn.
    RobotModeTriggers.test()
        .and(controller.x())
        .whileTrue(
            DriveCommands.measureVoltsCommand(this)
                .withInterruptBehavior(InterruptionBehavior.kCancelIncoming));
    RobotModeTriggers.test()
        .and(controller.start())
        .whileTrue(
            DriveCommands.measureWheelsCommand(this)
                .withInterruptBehavior(InterruptionBehavior.kCancelIncoming));
  }

  /** Returns the module states (turn angles and drive velocities) for all of the modules. */
  @AutoLogOutput(key = "Drive/Actual Wheels")
  private SwerveModuleState[] getModuleStates() {
    SwerveModuleState[] states = new SwerveModuleState[4];
    for (int i = 0; i < 4; i++) {
      states[i] = modules[i].getState();
    }
    return states;
  }

  /** Returns the module positions (turn angles and drive positions) for all of the modules. */
  private SwerveModulePosition[] getModulePositions() {
    SwerveModulePosition[] states = new SwerveModulePosition[4];
    for (int i = 0; i < 4; i++) {
      states[i] = modules[i].getPosition();
    }
    return states;
  }

  /** Returns the measured chassis speeds of the robot. */
  @AutoLogOutput(key = "Drive/Actual Movement")
  public ChassisSpeeds getChassisSpeeds() {
    return kinematics.toChassisSpeeds(getModuleStates());
  }

  /** Returns the position of each module in radians. */
  public double[] getWheelRadiusCharacterizationPositions() {
    double[] values = new double[4];
    for (int i = 0; i < 4; i++) {
      values[i] = modules[i].getWheelRadiusCharacterizationPosition();
    }
    return values;
  }

  /** Returns the average velocity of the modules in rad/sec. */
  public double getFFCharacterizationVelocity() {
    double output = 0.0;
    for (int i = 0; i < 4; i++) {
      output += modules[i].getFFCharacterizationVelocity() / 4.0;
    }
    return output;
  }

  /** Returns the current odometry pose. */
  @AutoLogOutput(key = "Drive/Robot Pose")
  public Pose2d getPose() {
    return poseEstimator.getEstimatedPosition();
  }

  /** Returns the current odometry rotation. */
  public Rotation2d getRotation() {
    return getPose().getRotation();
  }

  /** Resets the current odometry pose. */
  public void setPose(Pose2d pose) {
    poseEstimator.resetPosition(rawGyroRotation, getModulePositions(), pose);
  }

  /** Adds a new timestamped vision measurement. */
  public void addVisionMeasurement(
      Pose2d visionRobotPoseMeters,
      double timestampSeconds,
      Matrix<N3, N1> visionMeasurementStdDevs) {
    poseEstimator.addVisionMeasurement(
        visionRobotPoseMeters, timestampSeconds, visionMeasurementStdDevs);
  }

  /** Returns the maximum linear speed in meters per sec. */
  public double getMaxLinearSpeedMetersPerSec() {
    return kMaxSpeedMetersPerSec;
  }

  /** Returns the maximum angular speed in radians per sec. */
  public double getMaxAngularSpeedRadPerSec() {
    return kMaxSpeedMetersPerSec / kDriveBaseRadiusMeters;
  }
}
