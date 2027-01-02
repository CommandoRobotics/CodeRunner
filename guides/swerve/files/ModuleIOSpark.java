// Copyright (c) 2021-2026 Littleton Robotics
// http://github.com/Mechanical-Advantage
//
// Use of this source code is governed by a BSD
// license that can be found in AdvantageKit-License.md, in this folder.
// Changed by FRC 5889.

package frc.robot.subsystems.drive;

import static frc.robot.subsystems.drive.DriveConstants.*;
import static frc.robot.subsystems.drive.SparkUtil.*;

import com.ctre.phoenix6.StatusCode;
import com.ctre.phoenix6.StatusSignal;
import com.ctre.phoenix6.configs.CANcoderConfiguration;
import com.ctre.phoenix6.hardware.CANcoder;
import com.ctre.phoenix6.signals.SensorDirectionValue;
import com.revrobotics.PersistMode;
import com.revrobotics.REVLibError;
import com.revrobotics.RelativeEncoder;
import com.revrobotics.ResetMode;
import com.revrobotics.spark.ClosedLoopSlot;
import com.revrobotics.spark.FeedbackSensor;
import com.revrobotics.spark.SparkBase;
import com.revrobotics.spark.SparkBase.ControlType;
import com.revrobotics.spark.SparkClosedLoopController;
import com.revrobotics.spark.SparkClosedLoopController.ArbFFUnits;
//? drivecontroller=flex
import com.revrobotics.spark.SparkFlex;
//? end
//? drivecontroller=max
//? steercontroller=flex
import com.revrobotics.spark.SparkFlex;
//? end
//? end
import com.revrobotics.spark.SparkLowLevel.MotorType;
//? drivecontroller=max
import com.revrobotics.spark.SparkMax;
//? end
//? drivecontroller=flex
//? steercontroller=max
import com.revrobotics.spark.SparkMax;
//? end
//? end
import com.revrobotics.spark.config.SparkBaseConfig.IdleMode;
//? drivecontroller=flex
import com.revrobotics.spark.config.SparkFlexConfig;
//? end
//? drivecontroller=max
//? steercontroller=flex
import com.revrobotics.spark.config.SparkFlexConfig;
//? end
//? end
//? drivecontroller=max
import com.revrobotics.spark.config.SparkMaxConfig;
//? end
//? drivecontroller=flex
//? steercontroller=max
import com.revrobotics.spark.config.SparkMaxConfig;
//? end
//? end
import edu.wpi.first.math.MathUtil;
import edu.wpi.first.math.filter.Debouncer;
import edu.wpi.first.math.geometry.Rotation2d;
import edu.wpi.first.math.util.Units;
import edu.wpi.first.units.measure.Angle;
import java.util.Queue;
import java.util.function.DoubleSupplier;

/**
 * The real swerve module: a {{driveMotorName}} on a {{driveSparkName}} to drive, a
 * {{steerMotorName}} on a {{steerSparkName}} to steer, and a CANcoder.
 *
 * <p>The CANcoder still knows the wheel's angle after the robot was switched off. When the code
 * starts, that angle is copied to the steering motor's own encoder, which is used from then on.
 */
public class ModuleIOSpark implements ModuleIO {
  private final double offsetDeg;

  // Hardware objects
  private final SparkBase driveSpark;
  private final SparkBase turnSpark;
  private final RelativeEncoder driveEncoder;
  private final RelativeEncoder turnEncoder;
  private final CANcoder cancoder;
  private final StatusSignal<Angle> cancoderPosition;

  // Closed loop controllers
  private final SparkClosedLoopController driveController;
  private final SparkClosedLoopController turnController;

  // Queue inputs from odometry thread
  private final Queue<Double> timestampQueue;
  private final Queue<Double> drivePositionQueue;
  private final Queue<Double> turnPositionQueue;

  // Connection debouncers
  private final Debouncer driveConnectedDebounce =
      new Debouncer(0.5, Debouncer.DebounceType.kFalling);
  private final Debouncer turnConnectedDebounce =
      new Debouncer(0.5, Debouncer.DebounceType.kFalling);

  private final Debouncer turnSensorConnectedDebounce =
      new Debouncer(0.5, Debouncer.DebounceType.kFalling);

  // Whether the steering motor's encoder has been given the CANcoder's angle yet.
  private boolean steerIsSet = false;

  public ModuleIOSpark(int module) {
    offsetDeg =
        switch (module) {
          case 0 -> kFrontLeftOffsetDeg;
          case 1 -> kFrontRightOffsetDeg;
          case 2 -> kBackLeftOffsetDeg;
          default -> kBackRightOffsetDeg;
        };
    driveSpark =
        new {{DriveSpark}}(
            switch (module) {
              case 0 -> kFrontLeftDriveCanId;
              case 1 -> kFrontRightDriveCanId;
              case 2 -> kBackLeftDriveCanId;
              default -> kBackRightDriveCanId;
            },
            MotorType.kBrushless);
    turnSpark =
        new {{SteerSpark}}(
            switch (module) {
              case 0 -> kFrontLeftSteerCanId;
              case 1 -> kFrontRightSteerCanId;
              case 2 -> kBackLeftSteerCanId;
              default -> kBackRightSteerCanId;
            },
            MotorType.kBrushless);
    cancoder =
        new CANcoder(
            switch (module) {
              case 0 -> kFrontLeftCancoderCanId;
              case 1 -> kFrontRightCancoderCanId;
              case 2 -> kBackLeftCancoderCanId;
              default -> kBackRightCancoderCanId;
            });
    driveEncoder = driveSpark.getEncoder();
    turnEncoder = turnSpark.getEncoder();
    cancoderPosition = cancoder.getAbsolutePosition();
    driveController = driveSpark.getClosedLoopController();
    turnController = turnSpark.getClosedLoopController();

    // Configure drive motor
    var driveConfig = new {{DriveSpark}}Config();
    driveConfig
        .inverted(kDriveMotorInverted)
        .idleMode(IdleMode.kBrake)
        .smartCurrentLimit(kDriveCurrentLimitAmps)
        .voltageCompensation(12.0);
    driveConfig
        .encoder
        .positionConversionFactor(2.0 * Math.PI / kDriveGearRatio)
        .velocityConversionFactor(2.0 * Math.PI / 60.0 / kDriveGearRatio)
        .uvwMeasurementPeriod(10)
        .uvwAverageDepth(2);
    driveConfig
        .closedLoop
        .feedbackSensor(FeedbackSensor.kPrimaryEncoder)
        .pid(kDriveP, 0.0, 0.0);
    driveConfig
        .signals
        .primaryEncoderPositionAlwaysOn(true)
        .primaryEncoderPositionPeriodMs((int) (1000.0 / kOdometryFrequencyHz))
        .primaryEncoderVelocityAlwaysOn(true)
        .primaryEncoderVelocityPeriodMs(20)
        .appliedOutputPeriodMs(20)
        .busVoltagePeriodMs(20)
        .outputCurrentPeriodMs(20);
    tryUntilOk(
        driveSpark,
        5,
        () ->
            driveSpark.configure(
                driveConfig, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters));
    tryUntilOk(driveSpark, 5, () -> driveEncoder.setPosition(0.0));

    // Configure the CANcoder. The offset is kept in this code, so the CANcoder always reports the
    // same angle for the same wheel position.
    var cancoderConfig = new CANcoderConfiguration();
    cancoderConfig.MagnetSensor.SensorDirection =
        kSteerSensorInverted
            ? SensorDirectionValue.Clockwise_Positive
            : SensorDirectionValue.CounterClockwise_Positive;
    for (int i = 0; i < 5; i++) {
      if (cancoder.getConfigurator().apply(cancoderConfig, 0.25).isOK()) break;
    }
    cancoderPosition.setUpdateFrequency(50.0);

    // Configure turn motor
    var turnConfig = new {{SteerSpark}}Config();
    turnConfig
        .inverted(kSteerMotorInverted)
        .idleMode(IdleMode.kBrake)
        .smartCurrentLimit(kSteerCurrentLimitAmps)
        .voltageCompensation(12.0);
    turnConfig
        .encoder
        .positionConversionFactor(2.0 * Math.PI / kSteerGearRatio)
        .velocityConversionFactor(2.0 * Math.PI / 60.0 / kSteerGearRatio)
        .uvwAverageDepth(2);
    turnConfig
        .closedLoop
        .feedbackSensor(FeedbackSensor.kPrimaryEncoder)
        .positionWrappingEnabled(true)
        .positionWrappingInputRange(0.0, 2.0 * Math.PI)
        .pid(kSteerP, 0.0, kSteerD);
    turnConfig
        .signals
        .primaryEncoderPositionAlwaysOn(true)
        .primaryEncoderPositionPeriodMs((int) (1000.0 / kOdometryFrequencyHz))
        .primaryEncoderVelocityAlwaysOn(true)
        .primaryEncoderVelocityPeriodMs(20)
        .appliedOutputPeriodMs(20)
        .busVoltagePeriodMs(20)
        .outputCurrentPeriodMs(20);
    tryUntilOk(
        turnSpark,
        5,
        () ->
            turnSpark.configure(
                turnConfig, ResetMode.kResetSafeParameters, PersistMode.kPersistParameters));

    // Wait for a fresh angle, then start from it
    cancoderPosition.waitForUpdate(0.5);
    setSteerFromSensor();

    // Create odometry queues
    timestampQueue = SparkOdometryThread.getInstance().makeTimestampQueue();
    drivePositionQueue =
        SparkOdometryThread.getInstance().registerSignal(driveSpark, driveEncoder::getPosition);
    turnPositionQueue =
        SparkOdometryThread.getInstance().registerSignal(turnSpark, turnEncoder::getPosition);
  }

  /** Copies the CANcoder's angle to the steering motor's encoder, if the CANcoder is answering. */
  private void setSteerFromSensor() {
    if (!cancoderPosition.getStatus().isOK()) return;
    double radians =
        Units.rotationsToRadians(cancoderPosition.getValueAsDouble())
            - Units.degreesToRadians(offsetDeg);
    steerIsSet = turnEncoder.setPosition(radians) == REVLibError.kOk;
  }

  @Override
  public void updateInputs(ModuleIOInputs inputs) {
    // Update drive inputs
    sparkStickyFault = false;
    ifOk(driveSpark, driveEncoder::getPosition, (value) -> inputs.drivePositionRad = value);
    ifOk(driveSpark, driveEncoder::getVelocity, (value) -> inputs.driveVelocityRadPerSec = value);
    ifOk(
        driveSpark,
        new DoubleSupplier[] {driveSpark::getAppliedOutput, driveSpark::getBusVoltage},
        (values) -> inputs.driveAppliedVolts = values[0] * values[1]);
    ifOk(driveSpark, driveSpark::getOutputCurrent, (value) -> inputs.driveCurrentAmps = value);
    inputs.driveConnected = driveConnectedDebounce.calculate(!sparkStickyFault);

    // Update turn inputs
    sparkStickyFault = false;
    ifOk(
        turnSpark,
        turnEncoder::getPosition,
        (value) -> inputs.turnPosition = new Rotation2d(value));
    ifOk(turnSpark, turnEncoder::getVelocity, (value) -> inputs.turnVelocityRadPerSec = value);
    ifOk(
        turnSpark,
        new DoubleSupplier[] {turnSpark::getAppliedOutput, turnSpark::getBusVoltage},
        (values) -> inputs.turnAppliedVolts = values[0] * values[1]);
    ifOk(turnSpark, turnSpark::getOutputCurrent, (value) -> inputs.turnCurrentAmps = value);
    inputs.turnConnected = turnConnectedDebounce.calculate(!sparkStickyFault);

    // Update the CANcoder's inputs
    boolean sensorOk = cancoderPosition.refresh(false).getStatus() == StatusCode.OK;
    inputs.turnSensorConnected = turnSensorConnectedDebounce.calculate(sensorOk);
    if (sensorOk) {
      inputs.turnSensorPosition = Rotation2d.fromRotations(cancoderPosition.getValueAsDouble());
    }
    // It didn't answer when the code started, so try again now
    if (!steerIsSet) setSteerFromSensor();

    // Update odometry inputs
    inputs.odometryTimestamps =
        timestampQueue.stream().mapToDouble((Double value) -> value).toArray();
    inputs.odometryDrivePositionsRad =
        drivePositionQueue.stream().mapToDouble((Double value) -> value).toArray();
    inputs.odometryTurnPositions =
        turnPositionQueue.stream()
            .map((Double value) -> new Rotation2d(value))
            .toArray(Rotation2d[]::new);
    timestampQueue.clear();
    drivePositionQueue.clear();
    turnPositionQueue.clear();
  }

  @Override
  public void setDriveOpenLoop(double output) {
    driveSpark.setVoltage(output);
  }

  @Override
  public void setTurnOpenLoop(double output) {
    turnSpark.setVoltage(output);
  }

  @Override
  public void setDriveVelocity(double velocityRadPerSec) {
    double ffVolts = kDriveS * Math.signum(velocityRadPerSec) + kDriveV * velocityRadPerSec;
    driveController.setSetpoint(
        velocityRadPerSec,
        ControlType.kVelocity,
        ClosedLoopSlot.kSlot0,
        ffVolts,
        ArbFFUnits.kVoltage);
  }

  @Override
  public void setTurnPosition(Rotation2d rotation) {
    double setpoint = MathUtil.inputModulus(rotation.getRadians(), 0.0, 2.0 * Math.PI);
    turnController.setSetpoint(setpoint, ControlType.kPosition);
  }

  @Override
  public void setGains(double driveP, double turnP, double turnD) {
    var driveConfig = new {{DriveSpark}}Config();
    driveConfig.closedLoop.pid(driveP, 0.0, 0.0);
    driveSpark.configureAsync(
        driveConfig, ResetMode.kNoResetSafeParameters, PersistMode.kNoPersistParameters);
    var turnConfig = new {{SteerSpark}}Config();
    turnConfig.closedLoop.pid(turnP, 0.0, turnD);
    turnSpark.configureAsync(
        turnConfig, ResetMode.kNoResetSafeParameters, PersistMode.kNoPersistParameters);
  }
}
