// app/password-login.js
import React, { useState } from "react";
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
import { useRouter } from "expo-router";

const API_BASE = "https://0.0.0.0:4000";

async function safeJson(res) {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { message: text || "Unexpected server response." };
  }
}

async function loginWithPassword(email, password) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: controller.signal,
    });

    const data = await safeJson(res);
    if (!res.ok) throw new Error(data?.message || `Login failed (${res.status})`);
    return data;
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("Request timed out. Confirm backend is running.");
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

export default function PasswordLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    const e = email.trim().toLowerCase();
    const p = password.trim();

    if (!e || !p) {
      Alert.alert("Missing information", "Please enter both email and password.");
      return;
    }

    try {
      setLoading(true);
      const result = await loginWithPassword(e, p);

      const token = result?.token;
      
      if (!token) throw new Error("Login succeeded but no token received.");

      const displayName = result?.user?.displayName || result?.user?.username || e.split('@')[0];
      
      await SecureStore.setItemAsync("AUTH_TOKEN", token);
      await SecureStore.setItemAsync("USER_NAME", String(displayName || ""));
      await SecureStore.setItemAsync("USER_EMAIL", e);
      
      // Store user info if available
      if (result?.user) {
        await SecureStore.setItemAsync("USER_ID", result.user.id || "");
        await SecureStore.setItemAsync("USER_DISPLAY", result.user.displayName || "");
      }
      
      router.replace("/welcome");
      
    } catch (e2) {
      Alert.alert("Login Failed", e2?.message || "Invalid email or password");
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
            <TouchableOpacity onPress={() => router.back()}>
              <Text style={styles.backButton}>← Back</Text>
            </TouchableOpacity>
            <Text style={styles.topbarTitle}>Infinity Care Partners</Text>
            <View style={{ width: 60 }} /> {/* Spacer for balance */}
          </View>

          <ScrollView
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.card}>
              <Text style={styles.formTitle}>Password Login</Text>

              <Text style={styles.label}>Email</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="Enter your email"
                placeholderTextColor="#9ca3af"
                autoCapitalize="none"
                keyboardType="email-address"
                style={styles.input}
              />

              <Text style={[styles.label, { marginTop: 10 }]}>Password</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="Enter your password"
                placeholderTextColor="#9ca3af"
                secureTextEntry
                style={styles.input}
                onSubmitEditing={handleLogin}
              />

              <TouchableOpacity
                style={[styles.button, loading && styles.disabled]}
                onPress={handleLogin}
                disabled={loading}
              >
                <Text style={styles.buttonText}>
                  {loading ? "Signing in..." : "Sign in"}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.forgotPasswordButton}
                onPress={() => {
                  Alert.alert(
                    "Reset Password",
                    "You'll need to verify your email with an OTP to reset your password.",
                    [
                      { text: "Cancel", style: "cancel" },
                      { 
                        text: "Continue", 
                        onPress: () => router.replace("/") 
                      }
                    ]
                  );
                }}
              >
                <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.alternateLoginButton}
                onPress={() => router.replace("/")}
              >
                <Text style={styles.alternateLoginText}>Login with OTP instead</Text>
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    color: "#3b82f6",
    fontWeight: "600",
    fontSize: 14,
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
    marginBottom: 14,
    textAlign: "center",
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
  forgotPasswordButton: {
    marginTop: 16,
    paddingVertical: 10,
    alignItems: "center",
  },
  forgotPasswordText: {
    color: "#6b7280",
    fontWeight: "600",
    fontSize: 14,
    textDecorationLine: "underline",
  },
  alternateLoginButton: {
    marginTop: 12,
    paddingVertical: 10,
    alignItems: "center",
  },
  alternateLoginText: {
    color: "#3b82f6",
    fontWeight: "600",
    fontSize: 14,
  },
});