// app/change-password.js - FIXED VERSION
import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TouchableWithoutFeedback,
  Keyboard,
  SafeAreaView,
} from "react-native";
import * as SecureStore from "expo-secure-store";
import { useRouter, useLocalSearchParams } from "expo-router";

const API_BASE = "http://10.0.0.0:4000";

async function safeJson(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { message: text || "Unexpected server response." };
  }
}

async function setPassword(tempToken, password, confirmPassword) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(`${API_BASE}/api/auth/set-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tempToken, password, confirmPassword }),
      signal: controller.signal,
    });

    const data = await safeJson(res);
    if (!res.ok) throw new Error(data?.message || `Password setup failed (${res.status})`);
    return data;
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("Request timed out. Please try again.");
    }
    const m = (err?.message || "").toLowerCase();
    if (m.includes("network request failed") || m.includes("connection refused")) {
      throw new Error(`Cannot reach backend. Check your connection.`);
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export default function ChangePasswordPage() {
  const router = useRouter();
  const params = useLocalSearchParams();
  
  const [password, setPasswordInput] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [tempToken, setTempToken] = useState("");
  const [email, setEmail] = useState("");
  const [isNewUser, setIsNewUser] = useState(true);

  useEffect(() => {
    const loadData = async () => {
      try {
        // Get data from params first
        if (params.email) setEmail(params.email);
        if (params.tempToken) setTempToken(params.tempToken);
        if (params.isNewUser) setIsNewUser(params.isNewUser === "true");
        
        // Also check SecureStore
        const storedToken = await SecureStore.getItemAsync("TEMP_TOKEN");
        const storedEmail = await SecureStore.getItemAsync("USER_EMAIL");
        
        if (storedToken && !tempToken) setTempToken(storedToken);
        if (storedEmail && !email) setEmail(storedEmail);
        
        console.log("ChangePassword params:", params);
        console.log("Temp token exists:", !!storedToken);
        
        // If no temp token, redirect back to login
        if (!storedToken && !params.tempToken) {
          Alert.alert(
            "Session Expired",
            "Please login again with OTP.",
            [{ text: "OK", onPress: () => router.replace("/") }]
          );
        }
      } catch (error) {
        console.error("Error loading data:", error);
      }
    };
    
    loadData();
  }, []);

  const handleSetPassword = async () => {
    const p = password.trim();
    const cp = confirmPassword.trim();

    if (!p || !cp) {
      Alert.alert("Missing information", "Please enter and confirm your password.");
      return;
    }

    if (p !== cp) {
      Alert.alert("Passwords don't match", "Please make sure both passwords are the same.");
      return;
    }

    if (p.length < 6) {
      Alert.alert("Password too short", "Password must be at least 6 characters.");
      return;
    }

    const tokenToUse = tempToken || params.tempToken;
    
    if (!tokenToUse) {
      Alert.alert("Session expired", "Please request a new OTP and try again.");
      router.replace("/");
      return;
    }

    try {
      setLoading(true);
      console.log("Setting password with token:", tokenToUse.substring(0, 20) + "...");
      
      const result = await setPassword(tokenToUse, p, cp);

      const token = result?.token;
      
      if (!token) {
        throw new Error("Password set but no login token received.");
      }

      const displayName = result?.user?.displayName || result?.user?.username || email.split('@')[0];
      
      // Store authentication tokens
      await SecureStore.setItemAsync("AUTH_TOKEN", token);
      await SecureStore.setItemAsync("USER_NAME", String(displayName || ""));
      await SecureStore.setItemAsync("USER_EMAIL", email);
      
      // Clean up temp token
      await SecureStore.deleteItemAsync("TEMP_TOKEN");
      
      // Store user info if available
      if (result?.user) {
        await SecureStore.setItemAsync("USER_ID", result.user.id || "");
        await SecureStore.setItemAsync("USER_DISPLAY", result.user.displayName || "");
      }
      
      Alert.alert(
        "Success", 
        isNewUser 
          ? "Password set successfully! You are now logged in."
          : "Password reset successfully! You are now logged in.",
        [{ text: "OK", onPress: () => router.replace("/welcome") }]
      );
      
    } catch (e2) {
      console.error("Set password error:", e2);
      Alert.alert("Failed to Set Password", e2?.message || "Please try again.");
      
      // If token is invalid, go back to login
      if (e2.message.includes("Invalid") || e2.message.includes("expired")) {
        await SecureStore.deleteItemAsync("TEMP_TOKEN");
        router.replace("/");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <KeyboardAvoidingView
          style={styles.screen}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          keyboardVerticalOffset={Platform.OS === "ios" ? 10 : 0}
        >
          {/* Topbar */}
          <View style={styles.topbar}>
            <Text style={styles.topbarTitle}>Infinity Care Partners</Text>
          </View>

          <ScrollView
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.card}>
              <Text style={styles.formTitle}>
                {isNewUser ? "Set Your Password" : "Reset Password"}
              </Text>
              
              {email ? (
                <View style={styles.emailContainer}>
                  <Text style={styles.emailText}>Account: {email}</Text>
                </View>
              ) : null}
              
              <Text style={styles.subtitle}>
                {isNewUser 
                  ? "Create a secure password for your account"
                  : "Enter a new password for your account"}
              </Text>

              <View style={styles.inputContainer}>
                <Text style={styles.label}>New Password</Text>
                <TextInput
                  value={password}
                  onChangeText={setPasswordInput}
                  placeholder="Enter new password"
                  placeholderTextColor="#9ca3af"
                  secureTextEntry
                  style={styles.input}
                  autoFocus
                />
              </View>

              <View style={styles.inputContainer}>
                <Text style={styles.label}>Confirm Password</Text>
                <TextInput
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Confirm new password"
                  placeholderTextColor="#9ca3af"
                  secureTextEntry
                  style={styles.input}
                  onSubmitEditing={handleSetPassword}
                />
              </View>

              <View style={styles.passwordRules}>
                <Text style={styles.ruleText}>• Must be at least 6 characters</Text>
                <Text style={styles.ruleText}>• Should include letters and numbers</Text>
                <Text style={styles.ruleText}>• Avoid common passwords</Text>
              </View>

              <TouchableOpacity
                style={[styles.button, loading && styles.disabled]}
                onPress={handleSetPassword}
                disabled={loading}
              >
                <Text style={styles.buttonText}>
                  {loading ? "Setting..." : isNewUser ? "Set Password & Continue" : "Reset Password"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => {
                  Alert.alert(
                    "Cancel",
                    "Are you sure? You'll need to start over with OTP verification.",
                    [
                      { text: "Continue Setup", style: "cancel" },
                      { 
                        text: "Cancel", 
                        style: "destructive",
                        onPress: async () => {
                          await SecureStore.deleteItemAsync("TEMP_TOKEN");
                          router.replace("/");
                        }
                      }
                    ]
                  );
                }}
                disabled={loading}
              >
                <Text style={styles.cancelButtonText}>Cancel Setup</Text>
              </TouchableOpacity>
            </View>

            <View style={{ height: 28 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#ffffff" },
  screen: { flex: 1, backgroundColor: "#ffffff" },
  topbar: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb",
    backgroundColor: "#ffffff",
  },
  topbarTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#111827",
    letterSpacing: 0.2,
  },
  container: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 18,
    paddingVertical: 22,
    maxWidth: 520,
    alignSelf: "center",
    width: "100%",
  },
  card: {
    borderWidth: 1,
    borderColor: "#e5e7eb",
    borderRadius: 14,
    padding: 18,
    backgroundColor: "#ffffff",
  },
  formTitle: {
    fontSize: 22,
    fontWeight: "900",
    color: "#111827",
    marginBottom: 8,
    textAlign: "center",
  },
  emailContainer: {
    marginBottom: 4,
    alignItems: 'center',
  },
  emailText: {
    fontSize: 14,
    color: "#6b7280",
    textAlign: "center",
    fontStyle: "italic",
  },
  subtitle: {
    fontSize: 14,
    color: "#6b7280",
    textAlign: "center",
    marginBottom: 20,
  },
  inputContainer: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: "#374151",
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: "#111827",
    backgroundColor: "#ffffff",
  },
  passwordRules: {
    marginTop: 12,
    marginBottom: 16,
    padding: 12,
    backgroundColor: "#f9fafb",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  ruleText: {
    fontSize: 12,
    color: "#6b7280",
    marginBottom: 4,
  },
  button: {
    marginTop: 16,
    backgroundColor: "#111827",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
  },
  disabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: "#ffffff",
    fontWeight: "800",
    fontSize: 15,
  },
  cancelButton: {
    marginTop: 12,
    paddingVertical: 10,
    alignItems: "center",
  },
  cancelButtonText: {
    color: "#6b7280",
    fontWeight: "600",
    fontSize: 14,
  },
});