// Copyright (c) 2021-2026 Littleton Robotics
// http://github.com/Mechanical-Advantage
//
// Use of this source code is governed by a BSD
// license that can be found in AdvantageKit-License.md, in this folder.
// Changed by FRC 5889.

package frc.robot.subsystems.drive;

import static frc.robot.subsystems.drive.DriveConstants.*;

import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.filter.SlewRateLimiter;
import edu.wpi.first.math.geometry.Rotation2d;
import edu.wpi.first.math.geometry.Translation2d;
import edu.wpi.first.math.kinematics.ChassisSpeeds;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.wpilibj.DriverStation;
import edu.wpi.first.wpilibj.DriverStation.Alliance;
import edu.wpi.first.wpilibj.Timer;
import edu.wpi.first.wpilibj2.command.Command;
import edu.wpi.first.wpilibj2.command.Commands;
import edu.wpi.first.wpilibj2.command.button.CommandXboxController;
import org.littletonrobotics.junction.Logger;

/** Turns the driver's sticks into movement, and measures the robot. */
public class DriveCommands {
  // Ignore the sticks until they're pushed this far. Sticks never rest at exactly 0.
  private static final double kDeadband = 0.1;

  private static final double kVoltsStartDelay = 2.0; // Seconds
  private static final double kVoltsRampRate = 0.1; // Volts per second
  private static final double kMovingRadPerSec = 0.1; // Slower than this counts as standing still
  private static final double kSpinMaxSpeed = 0.5; // Radians per second
  private static final double kSpinRampRate = 0.25; // Radians per second, every second

  private DriveCommands() {}

  /** The direction that points away from the driver, who stands at their own alliance's wall. */
  public static Rotation2d awayFromDriver() {
    return DriverStation.getAlliance().orElse(Alliance.Blue) == Alliance.Red
        ? Rotation2d.kPi
        : Rotation2d.kZero;
  }

  /**
   * Drives with two sticks. Pushing the left stick away from you always moves the robot away from
   * you, whichever way the robot faces.
   *
   * @param speed how much of the top speed to use, from 0 to 1
   */
  public static Command joystickDrive(Drive drive, CommandXboxController controller, double speed) {
    return Commands.run(
        () -> {
          // On the controller, forward and left are negative
          Translation2d move = new Translation2d(-controller.getLeftY(), -controller.getLeftX());
          double turn = MathUtil.applyDeadband(-controller.getRightX(), kDeadband);

          // Squaring makes small movements of the stick gentler
          double amount = MathUtil.applyDeadband(Math.min(move.getNorm(), 1.0), kDeadband);
          double moveSpeed = amount * amount * speed * drive.getMaxLinearSpeedMetersPerSec();
          Rotation2d direction = amount > 0.0 ? move.getAngle() : Rotation2d.kZero;
          double turnSpeed =
              Math.copySign(turn * turn, turn) * speed * drive.getMaxAngularSpeedRadPerSec();

          drive.runVelocity(
              ChassisSpeeds.fromFieldRelativeSpeeds(
                  moveSpeed * direction.getCos(),
                  moveSpeed * direction.getSin(),
                  turnSpeed,
                  drive.getRotation().minus(awayFromDriver())));
        },
        drive);
  }

  /**
   * Measures kS and kV: pushes a little harder every second, and watches how fast the wheels go.
   * The results are worked out when the command stops.
   */
  public static Command measureVoltsCommand(Drive drive) {
    VoltsMeasurement data = new VoltsMeasurement();
    Timer timer = new Timer();

    return Commands.sequence(
            // Point all the wheels forward first
            drive.runOnce(data::clear),
            drive.run(() -> drive.runCharacterization(0.0)).withTimeout(kVoltsStartDelay),
            drive.runOnce(timer::restart),
            drive.run(
                () -> {
                  double volts = timer.get() * kVoltsRampRate;
                  drive.runCharacterization(volts);
                  data.add(Math.abs(drive.getFFCharacterizationVelocity()), volts);
                }))
        .finallyDo(data::report);
  }

  /** Finds the straight line that fits the samples best: volts = kS + kV * speed. */
  private static class VoltsMeasurement {
    private int n;
    private double sumX;
    private double sumY;
    private double sumXY;
    private double sumX2;

    void clear() {
      n = 0;
      sumX = sumY = sumXY = sumX2 = 0.0;
    }

    void add(double speed, double volts) {
      // Until the robot breaks loose, its speed says nothing about kV
      if (speed < kMovingRadPerSec) return;
      n++;
      sumX += speed;
      sumY += volts;
      sumXY += speed * volts;
      sumX2 += speed * speed;
    }

    void report() {
      double bottom = n * sumX2 - sumX * sumX;
      if (n < 50 || bottom <= 0.0) {
        System.out.println("Not enough to measure kS and kV. Hold the button longer.");
        return;
      }
      double kS = (sumY * sumX2 - sumX * sumXY) / bottom;
      double kV = (n * sumXY - sumX * sumY) / bottom;
      Logger.recordOutput("Drive/Measured/kS", kS);
      Logger.recordOutput("Drive/Measured/kV", kV);
      System.out.printf("Measured kS: %.4f  kV: %.4f%n", kS, kV);
    }
  }

  /**
   * Measures the wheels: turns the robot on the spot, and compares how far the gyro says it turned
   * with how far the wheels rolled. The results are worked out when the command stops.
   */
  public static Command measureWheelsCommand(Drive drive) {
    SlewRateLimiter limiter = new SlewRateLimiter(kSpinRampRate);
    WheelMeasurement data = new WheelMeasurement();

    return Commands.parallel(
        Commands.sequence(
            drive.runOnce(() -> limiter.reset(0.0)),
            drive.run(
                () ->
                    drive.runVelocity(
                        new ChassisSpeeds(0.0, 0.0, limiter.calculate(kSpinMaxSpeed))))),
        Commands.sequence(
                Commands.runOnce(() -> data.started = false),
                // Let the wheels finish pointing the right way
                Commands.waitSeconds(1.0),
                Commands.runOnce(() -> data.start(drive)),
                Commands.run(() -> data.update(drive)))
            .finallyDo(() -> data.report(drive)));
  }

  private static class WheelMeasurement {
    private boolean started;
    private double[] startPositions;
    private Rotation2d lastAngle;
    private double turned;

    void start(Drive drive) {
      startPositions = drive.getWheelRadiusCharacterizationPositions();
      lastAngle = drive.getRotation();
      turned = 0.0;
      started = true;
    }

    void update(Drive drive) {
      Rotation2d angle = drive.getRotation();
      turned += Math.abs(angle.minus(lastAngle).getRadians());
      lastAngle = angle;
      Logger.recordOutput("Drive/Measured/Turns", Units.radiansToRotations(turned));
    }

    void report(Drive drive) {
      if (!started || turned < 2.0 * Math.PI) {
        System.out.println("Not enough to measure the wheels. Hold the button for a full turn.");
        return;
      }
      double[] positions = drive.getWheelRadiusCharacterizationPositions();
      double rolled = 0.0;
      for (int i = 0; i < 4; i++) {
        rolled += Math.abs(positions[i] - startPositions[i]) / 4.0;
      }
      double diameter = Units.metersToInches(2.0 * turned * kDriveBaseRadiusMeters / rolled);
      Logger.recordOutput("Drive/Measured/Wheel Diameter", diameter);
      System.out.printf("Measured wheel diameter: %.3f inches%n", diameter);
    }
  }
}
