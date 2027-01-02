// Copyright (c) 2021-2026 Littleton Robotics
// http://github.com/Mechanical-Advantage
//
// Use of this source code is governed by a BSD
// license that can be found in AdvantageKit-License.md, in this folder.
// Changed by FRC 5889.

package frc.robot.subsystems.drive;

import edu.wpi.first.math.geometry.Translation2d;
import edu.wpi.first.math.system.plant.DCMotor;
import edu.wpi.first.math.util.Units;

/**
 * Every number that describes the swerve drive.
 *
 * <p>Front, back, left and right are always the robot's own, as if you were sitting on it and
 * looking forward. The wheels are always in the same order: front left, front right, back left,
 * back right.
 */
public final class DriveConstants {
  private DriveConstants() {}

  /** Is the drive on the robot and plugged in? Change this to false to run the robot without it. */
  public static final boolean kInstalled = true;

  // GUIDE: front-left-ids
  /** CAN IDs of the front left wheel. */
  public static final int kFrontLeftDriveCanId = 0;

  public static final int kFrontLeftSteerCanId = 0;
  public static final int kFrontLeftCancoderCanId = 0;

  // GUIDE: front-right-ids
  /** CAN IDs of the front right wheel. */
  public static final int kFrontRightDriveCanId = 0;

  public static final int kFrontRightSteerCanId = 0;
  public static final int kFrontRightCancoderCanId = 0;

  // GUIDE: back-left-ids
  /** CAN IDs of the back left wheel. */
  public static final int kBackLeftDriveCanId = 0;

  public static final int kBackLeftSteerCanId = 0;
  public static final int kBackLeftCancoderCanId = 0;

  // GUIDE: back-right-ids
  /** CAN IDs of the back right wheel. */
  public static final int kBackRightDriveCanId = 0;

  public static final int kBackRightSteerCanId = 0;
  public static final int kBackRightCancoderCanId = 0;

//? gyro=pigeon2
  // GUIDE: gyro-id
  /** CAN ID of the Pigeon gyro. */
  public static final int kPigeonCanId = 0;

//? end
  // GUIDE: track-width
  /** From the center of the left wheels to the center of the right wheels, in inches. */
  public static final double kTrackWidthInches = 0.0;

  // GUIDE: wheel-base
  /** From the center of the front wheels to the center of the back wheels, in inches. */
  public static final double kWheelBaseInches = 0.0;

  // GUIDE: wheel-diameter
  /** How wide a wheel is, from one side across to the other, in inches. */
  public static final double kWheelDiameterInches = 0.0;

  // GUIDE: gear-ratios
  /** How many times the drive motor turns for one turn of the wheel: MK4i, {{gearName}} gears. */
  public static final double kDriveGearRatio = {{driveRatio}};

  /** How many times the steering motor turns to point the wheel once around: every MK4i. */
  public static final double kSteerGearRatio = 150.0 / 7.0;

  /** The fastest a {{driveMotorName}} can spin, in turns per minute. */
  public static final double kDriveMotorFreeSpeedRpm = {{driveMotorRpm}};

  /** How far the robot moves in one turn of a wheel, in meters. */
  public static final double kWheelCircumferenceMeters =
      Math.PI * Units.inchesToMeters(kWheelDiameterInches);

  /** The top speed of a perfect robot with these motors and gears, in meters per second. */
  public static final double kPerfectSpeedMetersPerSec =
      kDriveMotorFreeSpeedRpm / 60.0 / kDriveGearRatio * kWheelCircumferenceMeters;

  /** The volts a perfect robot needs for each radian per second that a wheel turns. */
  public static final double kPerfectDriveV =
      12.0 / (Units.rotationsPerMinuteToRadiansPerSecond(kDriveMotorFreeSpeedRpm) / kDriveGearRatio);

  // GUIDE: top-speed
  /** The fastest the robot can drive, in meters per second. Measured on the real robot. */
  public static final double kMaxSpeedMetersPerSec = kPerfectSpeedMetersPerSec;

  /** How much of the top speed the driver gets. 1.0 is all of it, and 0.5 is half. */
  public static final double kDriverSpeed = 1.0;

  /** How much of that is left while the driver holds the slow button. */
  public static final double kSlowSpeed = 0.25;

  // GUIDE: current-limits
  /** The most electric current each drive motor may use, in amps. */
  public static final int kDriveCurrentLimitAmps = 50;

  /** The most electric current each steering motor may use, in amps. */
  public static final int kSteerCurrentLimitAmps = 20;

  // GUIDE: directions
  /** Change this if the sensor angle goes down when a wheel is turned to the left. */
  public static final boolean kSteerSensorInverted = false;

  /** Change this if the motor angle and the sensor angle go opposite ways. */
  public static final boolean kSteerMotorInverted = true;

  /** Change this if the distance goes down when a wheel rolls forward. */
  public static final boolean kDriveMotorInverted = true;

  // GUIDE: wheel-offsets
  /** What each wheel's sensor reads, in degrees, when the wheel points straight ahead. */
  public static final double kFrontLeftOffsetDeg = 0.0;

  public static final double kFrontRightOffsetDeg = 0.0;
  public static final double kBackLeftOffsetDeg = 0.0;
  public static final double kBackRightOffsetDeg = 0.0;

  // GUIDE: steer-gains
  /** Proportional, steering: how hard a wheel turns toward the angle it should have. */
  public static final double kSteerP = 2.0;

  /** Derivative, steering: calms a wheel that shakes. */
  public static final double kSteerD = 0.0;

  // GUIDE: drive-gains
  /** Static: the volts that only just get the robot moving. */
  public static final double kDriveS = 0.0;

  /** Velocity: the volts for each radian per second that a wheel turns. */
  public static final double kDriveV = kPerfectDriveV;

  /** Proportional, driving: extra push when a wheel's speed is wrong. */
  public static final double kDriveP = 0.0;

  // Everything below is worked out from the numbers above, or never needs changing.

  /** How many times a second the real robot works out where it is. */
  public static final double kOdometryFrequencyHz = 100.0;

  public static final double kTrackWidthMeters = Units.inchesToMeters(kTrackWidthInches);
  public static final double kWheelBaseMeters = Units.inchesToMeters(kWheelBaseInches);
  public static final double kWheelRadiusMeters = Units.inchesToMeters(kWheelDiameterInches) / 2.0;

  /** From the center of the robot to each wheel, in meters. */
  public static final double kDriveBaseRadiusMeters =
      Math.hypot(kTrackWidthMeters / 2.0, kWheelBaseMeters / 2.0);

  /** Where each wheel is, measured forward and to the left from the center of the robot. */
  public static final Translation2d[] kModuleTranslations = {
    new Translation2d(kWheelBaseMeters / 2.0, kTrackWidthMeters / 2.0),
    new Translation2d(kWheelBaseMeters / 2.0, -kTrackWidthMeters / 2.0),
    new Translation2d(-kWheelBaseMeters / 2.0, kTrackWidthMeters / 2.0),
    new Translation2d(-kWheelBaseMeters / 2.0, -kTrackWidthMeters / 2.0)
  };

  /** What each wheel is called in AdvantageScope. */
  public static final String[] kModuleNames = {
    "Front Left", "Front Right", "Back Left", "Back Right"
  };

  /** The motors, as WPILib's simulator knows them. */
  public static final DCMotor kDriveMotorModel = {{driveMotorModel}};

  public static final DCMotor kSteerMotorModel = {{steerMotorModel}};

  // The pretend robot has its own numbers, because it has no friction or wear.
  public static final double kSimDriveV = kPerfectDriveV;
  public static final double kSimDriveP = 0.05;
  public static final double kSimSteerP = 8.0;
}
