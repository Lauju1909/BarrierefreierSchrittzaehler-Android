package de.lauri.schrittzaehler;

import static org.junit.Assert.*;

import org.junit.Test;

public class StepTrackingServiceTest {

    @Test
    public void computeStepDelta_firstReadingReturnsZeroAndPreservesExistingSteps() {
        assertEquals(0, StepTrackingService.computeStepDelta(5000, -1));
        assertEquals(0, StepTrackingService.computeStepDelta(0, -1));
    }

    @Test
    public void computeStepDelta_normalIncrementReturnsDifference() {
        assertEquals(15, StepTrackingService.computeStepDelta(5015, 5000));
        assertEquals(0, StepTrackingService.computeStepDelta(5000, 5000));
    }

    @Test
    public void computeStepDelta_sensorResetAfterRebootReturnsCurrentValue() {
        // Sensor war bei 5000, nach Reboot bei 12 -> 12 neue Schritte seit Reboot
        assertEquals(12, StepTrackingService.computeStepDelta(12, 5000));
        assertEquals(0, StepTrackingService.computeStepDelta(0, 5000));
    }

    @Test
    public void computeStepDelta_negativeSensorValueReturnsZero() {
        assertEquals(0, StepTrackingService.computeStepDelta(-5, 100));
    }

    @Test
    public void isShakeTrigger_detectsStrongShakeAndIgnoresNormalWalking() {
        assertFalse(StepTrackingService.isShakeTrigger(2.0f, 3.0f, 1.5f));
        assertFalse(StepTrackingService.isShakeTrigger(15.0f, 15.0f, 10.0f));
        assertTrue(StepTrackingService.isShakeTrigger(17.0f, 17.0f, 1.0f));
        assertTrue(StepTrackingService.isShakeTrigger(23.0f, 1.0f, 1.0f));
        assertTrue(StepTrackingService.isShakeTrigger(1.0f, 23.0f, 1.0f));
        assertTrue(StepTrackingService.isShakeTrigger(1.0f, 1.0f, 23.0f));
    }

    @Test
    public void getTodayDateString_matchesIsoDateFormat() {
        String date = StepTrackingService.getTodayDateString();
        assertNotNull(date);
        assertTrue("Expected YYYY-MM-DD format, got: " + date, date.matches("\\d{4}-\\d{2}-\\d{2}"));
    }

    @Test
    public void shouldHandleShakeSpeech_onlyTrueWhenAppOpenAndShakeEnabled() {
        assertFalse(StepTrackingService.shouldHandleShakeSpeech(false, true));
        assertFalse(StepTrackingService.shouldHandleShakeSpeech(false, false));
        assertFalse(StepTrackingService.shouldHandleShakeSpeech(true, false));
        assertTrue(StepTrackingService.shouldHandleShakeSpeech(true, true));
    }
}
